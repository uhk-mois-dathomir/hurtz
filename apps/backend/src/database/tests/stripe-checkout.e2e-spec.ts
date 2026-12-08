import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { after, before, describe, it } from 'node:test';

import type { INestApplication } from '@nestjs/common';

import { User, UserRole } from '../../modules/auth/entities/user.entity';
import { Payment } from '../../modules/payments/entities/payment.entity';
import dataSource from '../data-source';
import { assertSafeE2eDatabase } from './test-database.guard';

const WEBHOOK_SECRET = 'whsec_e2e';
const ORIGIN = 'http://localhost:5173';
const ENVIRONMENT_KEYS = [
  'NODE_ENV',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_API_BASE_URL',
] as const;
const originalEnvironment = new Map(ENVIRONMENT_KEYS.map((key) => [key, process.env[key]]));

/** Checkout Sessions held by the Stripe API double, keyed by session id. */
const sessions = new Map<string, Record<string, unknown>>();
const refunds: URLSearchParams[] = [];

/** A minimal stand-in for the Stripe REST API: sessions, their retrieval and refunds. */
const stripe = createServer((incoming, outgoing) => {
  const chunks: Buffer[] = [];
  incoming.on('data', (chunk: Buffer) => chunks.push(chunk));
  incoming.on('end', () => {
    const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
    const send = (status: number, payload: unknown): void => {
      outgoing.writeHead(status, { 'content-type': 'application/json' });
      outgoing.end(JSON.stringify(payload));
    };
    if (incoming.headers.authorization !== 'Bearer sk_test_e2e') {
      send(401, { error: { type: 'invalid_request_error' } });
      return;
    }
    if (incoming.method === 'POST' && incoming.url === '/v1/checkout/sessions') {
      const id = `cs_test_e2e${sessions.size + 1}`;
      const session = {
        id,
        status: 'open',
        payment_status: 'unpaid',
        amount_total: Number(form.get('line_items[0][price_data][unit_amount]')),
        currency: form.get('line_items[0][price_data][currency]'),
        payment_intent: null,
        url: `https://checkout.stripe.test/c/pay/${id}`,
        success_url: form.get('success_url'),
        metadata: {
          reservationId: form.get('metadata[reservationId]'),
          userId: form.get('metadata[userId]'),
        },
      };
      sessions.set(id, session);
      send(200, session);
      return;
    }
    if (incoming.method === 'POST' && incoming.url === '/v1/refunds') {
      refunds.push(form);
      send(200, { id: `re_e2e${refunds.length}`, status: 'succeeded' });
      return;
    }
    const session = sessions.get(incoming.url?.split('/').at(-1) ?? '');
    if (session === undefined) send(404, { error: { type: 'invalid_request_error' } });
    else send(200, session);
  });
});

/** Marks the checkout as paid, as Stripe does once the card is charged. */
function payCheckout(sessionId: string): void {
  const session = sessions.get(sessionId);
  assert.ok(session);
  Object.assign(session, {
    status: 'complete',
    payment_status: 'paid',
    payment_intent: `pi_${sessionId}`,
    url: null,
  });
}

let app: INestApplication | undefined;
let baseUrl = '';

async function request(
  path: string,
  options: { readonly method?: string; readonly cookie?: string; readonly body?: unknown } = {},
): Promise<{ readonly response: Response; readonly body: unknown }> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.cookie !== undefined) headers.Cookie = options.cookie;
  if (options.method !== undefined) headers.Origin = ORIGIN;
  const response = await fetch(`${baseUrl}/api${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  return { response, body: text === '' ? null : (JSON.parse(text) as unknown) };
}

function getObject(value: unknown): Record<string, unknown> {
  assert.equal(typeof value, 'object');
  assert.notEqual(value, null);
  return value as Record<string, unknown>;
}

function getId(value: unknown): string {
  const { id } = getObject(value);
  assert.ok(typeof id === 'string');
  return id;
}

async function register(email: string, fullName: string): Promise<string> {
  const { response } = await request('/auth/register', {
    method: 'POST',
    body: { fullName, email, password: 'correct-horse-battery-staple' },
  });
  assert.equal(response.status, 201);
  const cookie = response.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie);
  return cookie;
}

/** Delivers an event the way Stripe does: no browser origin, a signed raw body. */
function postWebhook(event: unknown, secret = WEBHOOK_SECRET): Promise<Response> {
  const body = JSON.stringify(event);
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return fetch(`${baseUrl}/api/payments/stripe/webhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Stripe-Signature': `t=${timestamp},v1=${signature}`,
    },
    body,
  });
}

async function createUnpaidReservation(): Promise<{
  readonly admin: string;
  readonly customer: string;
  readonly reservationId: string;
}> {
  const admin = await register('checkout-admin@example.com', 'Checkout Admin');
  await dataSource
    .getRepository(User)
    .update({ email: 'checkout-admin@example.com' }, { role: UserRole.ADMIN });
  const customer = await register('checkout-customer@example.com', 'Checkout Customer');
  const branch = await request('/branches', {
    method: 'POST',
    cookie: admin,
    body: { name: 'Checkout branch' },
  });
  assert.equal(branch.response.status, 201);
  const vehicle = await request('/fleet', {
    method: 'POST',
    cookie: admin,
    body: {
      make: 'Skoda',
      model: 'Fabia',
      registrationPlate: 'PAY-0001',
      vin: 'TMBJG7NE7L0654321',
      category: 'COMPACT',
      transmission: 'MANUAL',
      fuelType: 'PETROL',
      seats: 5,
      dailyRate: 1000,
      currency: 'CZK',
      status: 'AVAILABLE',
      odometerKm: 100,
      branchName: 'Checkout branch',
      latitude: 50,
      longitude: 15,
    },
  });
  assert.equal(vehicle.response.status, 201);
  const start = Date.now() + 60_000;
  const period = {
    vehicleId: getId(vehicle.body),
    startAt: new Date(start).toISOString(),
    endAt: new Date(start + 86_400_000).toISOString(),
  };
  const quote = await request('/reservations/quote', { method: 'POST', body: period });
  assert.equal(quote.response.status, 200);
  const booking = await request('/reservations', {
    method: 'POST',
    cookie: customer,
    body: { ...period, quoteFingerprint: getObject(quote.body).fingerprint },
  });
  assert.equal(booking.response.status, 201);
  return { admin, customer, reservationId: getId(booking.body) };
}

async function cleanDatabase(): Promise<void> {
  assertSafeE2eDatabase();
  await dataSource.query(
    'TRUNCATE TABLE audit_logs, auth_sessions, reservation_idempotency, vehicle_blocks, ' +
      'reservations, vehicle_events, vehicles, branches, users RESTART IDENTITY CASCADE',
  );
}

describe('Stripe test-mode checkout over HTTP', () => {
  before(async () => {
    assertSafeE2eDatabase();
    await dataSource.initialize();
    await dataSource.runMigrations();
    await cleanDatabase();
    await new Promise<void>((resolve) => stripe.listen(0, '127.0.0.1', resolve));
    const address = stripe.address();
    assert.ok(address && typeof address !== 'string');
    // The environment is read when the application module is first loaded.
    process.env.NODE_ENV = 'test';
    process.env.STRIPE_SECRET_KEY = 'sk_test_e2e';
    process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
    process.env.STRIPE_API_BASE_URL = `http://127.0.0.1:${address.port}`;
    const { bootstrap } = await import('../../main');
    app = await bootstrap({ port: 0, host: '127.0.0.1' });
    baseUrl = await app.getUrl();
  });

  after(async () => {
    if (app !== undefined) await app.close();
    stripe.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      stripe.close((error) => (error ? reject(error) : resolve())),
    );
    for (const key of ENVIRONMENT_KEYS) {
      const value = originalEnvironment.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (dataSource.isInitialized) {
      await cleanDatabase();
      await dataSource.destroy();
    }
  });

  it('books a paid checkout exactly once and sends refunds back to the card', async () => {
    const fixture = await createUnpaidReservation();
    const gateway = await request('/payments/card-gateway', { cookie: fixture.customer });
    assert.equal(getObject(gateway.body).gateway, 'STRIPE');

    // With a real gateway the simulation can no longer mark a booking as paid.
    const simulated = await request('/payments/card', {
      method: 'POST',
      cookie: fixture.customer,
      body: { reservationId: fixture.reservationId, amount: 1000 },
    });
    assert.equal(simulated.response.status, 409);
    assert.equal(getObject(simulated.body).code, 'CARD_SIMULATION_DISABLED');

    const returnPath = `/reservations/${fixture.reservationId}`;
    const startCheckout = (amount: number, path = returnPath) =>
      request('/payments/checkout-sessions', {
        method: 'POST',
        cookie: fixture.customer,
        body: { reservationId: fixture.reservationId, amount, returnPath: path },
      });
    const partial = await startCheckout(500);
    assert.equal(partial.response.status, 409);
    assert.equal(getObject(partial.body).code, 'PAYMENT_AMOUNT_CHANGED');
    assert.equal((await startCheckout(1000, '//evil.example')).response.status, 400);
    assert.equal(sessions.size, 0);

    const checkout = await startCheckout(1000);
    assert.equal(checkout.response.status, 201);
    const [sessionId] = [...sessions.keys()];
    assert.ok(sessionId);
    assert.equal(getObject(checkout.body).url, `https://checkout.stripe.test/c/pay/${sessionId}`);
    assert.equal(sessions.get(sessionId)?.amount_total, 100_000);
    // The return address is built from the trusted origin and keeps Stripe's placeholder intact.
    assert.equal(
      sessions.get(sessionId)?.success_url,
      `${ORIGIN}${returnPath}?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    );

    const confirm = (cookie = fixture.customer) =>
      request(`/payments/checkout-sessions/${sessionId}/confirm`, { method: 'POST', cookie });
    const unpaid = await confirm();
    assert.equal(getObject(unpaid.body).status, 'OPEN');
    const countPayments = (): Promise<number> =>
      dataSource.getRepository(Payment).countBy({ reservationId: fixture.reservationId });
    assert.equal(await countPayments(), 0);

    payCheckout(sessionId);
    const stranger = await register('checkout-stranger@example.com', 'Checkout Stranger');
    assert.equal((await confirm(stranger)).response.status, 404);

    const event = { type: 'checkout.session.completed', data: { object: { id: sessionId } } };
    assert.equal((await postWebhook(event, 'whsec_wrong')).status, 400);
    assert.equal(await countPayments(), 0);

    // The browser return and the webhook race; the payment is booked once.
    const [returned, webhook] = await Promise.all([confirm(), postWebhook(event)]);
    assert.equal(returned.response.status, 200);
    assert.equal(webhook.status, 200);
    const paid = getObject(returned.body);
    assert.equal(paid.status, 'PAID');
    const payment = getObject(paid.payment);
    assert.equal(payment.method, 'CARD');
    assert.equal(payment.provider, 'STRIPE');
    assert.equal(payment.amount, 1000);
    assert.equal(getObject((await confirm()).body).status, 'PAID');
    assert.equal(await countPayments(), 1);

    const statement = await request(`/payments/reservations/${fixture.reservationId}/statement`, {
      cookie: fixture.customer,
    });
    assert.equal(getObject(statement.body).paymentStatus, 'PAID');
    assert.equal(getObject(statement.body).remainingAmount, 0);

    assert.ok(typeof payment.id === 'string');
    const refund = await request(`/payments/${payment.id}/refunds`, {
      method: 'POST',
      cookie: fixture.admin,
      body: { amount: 250 },
    });
    assert.equal(refund.response.status, 201);
    assert.equal(getObject(refund.body).provider, 'STRIPE');
    assert.equal(refunds.length, 1);
    assert.equal(refunds[0]?.get('payment_intent'), `pi_${sessionId}`);
    assert.equal(refunds[0]?.get('amount'), '25000');

    const refundId = getObject(refund.body).id;
    assert.ok(typeof refundId === 'string');
    const voided = await request(`/payments/${refundId}/void-refund`, {
      method: 'POST',
      cookie: fixture.admin,
    });
    assert.equal(voided.response.status, 409);
    assert.equal(getObject(voided.body).code, 'REFUND_VOID_GATEWAY');
  });
});
