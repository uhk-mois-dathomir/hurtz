import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { describe, it } from 'node:test';

import {
  BadGatewayException,
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { StripeClient } from '../clients/stripe.client';
import { StripeCheckoutService } from '../services/stripe-checkout.service';
import {
  isValidStripeSignature,
  STRIPE_SIGNATURE_TOLERANCE_SECONDS,
} from '../services/stripe-webhook-signature';

const WEBHOOK_SECRET = 'whsec_test';
const SESSION = {
  id: 'cs_test_a1B2',
  status: 'complete',
  payment_status: 'paid',
  amount_total: 150_000,
  currency: 'czk',
  payment_intent: 'pi_1',
  url: null,
  metadata: { reservationId: 'r', userId: 'u' },
};

function createService(overrides: Record<string, unknown> = {}): StripeCheckoutService {
  const config = new ConfigService({
    STRIPE_SECRET_KEY: 'sk_test_key',
    STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    STRIPE_API_BASE_URL: 'https://stripe.test',
    STRIPE_TIMEOUT_MS: 5000,
    ...overrides,
  });
  return new StripeCheckoutService(new StripeClient(config), config);
}

function sign(body: string, timestamp: number, secret = WEBHOOK_SECRET): string {
  const digest = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return `t=${timestamp},v1=${digest}`;
}

function readRequest(args: Parameters<typeof fetch>): { url: URL; init: RequestInit } {
  const [input, init] = args;
  assert.ok(input instanceof URL);
  return { url: input, init: init ?? {} };
}

describe('Stripe checkout boundary', () => {
  it('is enabled only when a secret key is configured', () => {
    assert.equal(createService().isEnabled(), true);
    const unconfigured = createService({
      STRIPE_SECRET_KEY: undefined,
      STRIPE_WEBHOOK_SECRET: undefined,
    });
    assert.equal(unconfigured.isEnabled(), false);
    assert.equal(unconfigured.isWebhookEnabled(), false);
  });

  it('creates a one-off payment session in the minor currency unit', async (t) => {
    t.mock.method(globalThis, 'fetch', async (...args: Parameters<typeof fetch>) => {
      const { url, init } = readRequest(args);
      assert.equal(url.href, 'https://stripe.test/v1/checkout/sessions');
      assert.equal(init.method, 'POST');
      const headers = new Headers(init.headers);
      assert.equal(headers.get('authorization'), 'Bearer sk_test_key');
      assert.equal(headers.get('idempotency-key'), 'key-1');
      assert.ok(init.body instanceof URLSearchParams);
      assert.equal(init.body.get('mode'), 'payment');
      assert.equal(init.body.get('line_items[0][price_data][currency]'), 'czk');
      assert.equal(init.body.get('line_items[0][price_data][unit_amount]'), '150000');
      assert.equal(init.body.get('line_items[0][price_data][product_data][name]'), 'Rental');
      assert.equal(init.body.get('metadata[reservationId]'), 'r');
      assert.equal(
        init.body.get('success_url'),
        'https://app.test/r?session_id={CHECKOUT_SESSION_ID}',
      );
      return Response.json({
        ...SESSION,
        status: 'open',
        payment_status: 'unpaid',
        payment_intent: null,
        url: 'https://checkout.stripe.test/c/pay',
      });
    });
    const session = await createService().createSession({
      amountCents: 150_000,
      currency: 'CZK',
      productName: 'Rental',
      successUrl: 'https://app.test/r?session_id={CHECKOUT_SESSION_ID}',
      cancelUrl: 'https://app.test/r',
      metadata: { reservationId: 'r', userId: 'u' },
      idempotencyKey: 'key-1',
    });
    assert.equal(session.url, 'https://checkout.stripe.test/c/pay');
    assert.equal(session.isPaid, false);
    assert.equal(session.currency, 'CZK');
  });

  it('treats a session as paid only when it is complete and paid', async (t) => {
    const mocked = t.mock.method(globalThis, 'fetch', async () => Response.json(SESSION));
    const paid = await createService().getSession(SESSION.id);
    assert.deepEqual(
      { isPaid: paid.isPaid, amountCents: paid.amountCents, paymentIntentId: paid.paymentIntentId },
      { isPaid: true, amountCents: 150_000, paymentIntentId: 'pi_1' },
    );
    mocked.mock.mockImplementation(async () =>
      Response.json({ ...SESSION, payment_status: 'unpaid' }),
    );
    assert.equal((await createService().getSession(SESSION.id)).isPaid, false);
  });

  it('turns provider failures into controlled gateway errors', async (t) => {
    const mocked = t.mock.method(globalThis, 'fetch', async () => {
      throw new TypeError('Connection refused');
    });
    await assert.rejects(createService().getSession(SESSION.id), ServiceUnavailableException);
    mocked.mock.mockImplementation(async () =>
      Response.json({ error: { type: 'invalid_request_error' } }, { status: 404 }),
    );
    await assert.rejects(createService().getSession(SESSION.id), NotFoundException);
    mocked.mock.mockImplementation(async () =>
      Response.json({ error: { type: 'api_error' } }, { status: 500 }),
    );
    await assert.rejects(createService().getSession(SESSION.id), BadGatewayException);
    mocked.mock.mockImplementation(async () => Response.json({ id: 'unexpected' }));
    await assert.rejects(createService().getSession(SESSION.id), BadGatewayException);
  });

  it('refunds a payment intent and returns the refund identifier', async (t) => {
    t.mock.method(globalThis, 'fetch', async (...args: Parameters<typeof fetch>) => {
      const { url, init } = readRequest(args);
      assert.equal(url.pathname, '/v1/refunds');
      assert.ok(init.body instanceof URLSearchParams);
      assert.equal(init.body.get('payment_intent'), 'pi_1');
      assert.equal(init.body.get('amount'), '2000');
      return Response.json({ id: 're_1', status: 'succeeded' });
    });
    assert.equal(await createService().refundPayment('pi_1', 2000, 'refund-key'), 're_1');
  });
});

describe('Stripe webhook authentication', () => {
  const now = 1_800_000_000;
  const body = JSON.stringify({
    type: 'checkout.session.completed',
    data: { object: { id: SESSION.id } },
  });

  it('accepts only an untampered body signed with the endpoint secret', () => {
    const raw = Buffer.from(body);
    assert.equal(isValidStripeSignature(raw, sign(body, now), WEBHOOK_SECRET, now), true);
    assert.equal(isValidStripeSignature(raw, sign(body, now, 'other'), WEBHOOK_SECRET, now), false);
    assert.equal(
      isValidStripeSignature(Buffer.from(body + ' '), sign(body, now), WEBHOOK_SECRET, now),
      false,
    );
    assert.equal(isValidStripeSignature(raw, undefined, WEBHOOK_SECRET, now), false);
    assert.equal(isValidStripeSignature(raw, 't=abc,v1=zz', WEBHOOK_SECRET, now), false);
  });

  it('rejects a replayed delivery outside the tolerance window', () => {
    const stale = now - STRIPE_SIGNATURE_TOLERANCE_SECONDS - 1;
    assert.equal(
      isValidStripeSignature(Buffer.from(body), sign(body, stale), WEBHOOK_SECRET, now),
      false,
    );
  });

  it('returns the paid checkout session of a signed event and ignores other events', () => {
    const service = createService();
    const timestamp = Math.floor(Date.now() / 1000);
    assert.equal(
      service.readPaidCheckoutSessionId(Buffer.from(body), sign(body, timestamp)),
      SESSION.id,
    );
    const other = JSON.stringify({ type: 'charge.updated', data: { object: { id: 'ch_1' } } });
    assert.equal(
      service.readPaidCheckoutSessionId(Buffer.from(other), sign(other, timestamp)),
      null,
    );
    assert.throws(
      () => service.readPaidCheckoutSessionId(Buffer.from(body), 't=1,v1=00'),
      BadRequestException,
    );
  });
});
