import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ConflictException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';

import { UserWriteRateLimiter } from '../../../common/security/user-write-rate-limiter';
import {
  StripeCheckoutService,
  type CreateCheckoutSessionInput,
  type StripeCheckoutSession,
} from '../../../integrations/stripe/services/stripe-checkout.service';
import { UserRole } from '../../auth/entities/user.entity';
import { CardGateway, CheckoutSessionStatus } from '../dto/card-checkout.dto';
import { CardCheckoutService } from '../services/card-checkout.service';
import {
  PaymentsService,
  type CollectedGatewayPayment,
  type GatewayPaymentResult,
} from '../services/payments.service';

const RESERVATION_ID = '3f0c5a52-7a43-4a0f-9a55-0d6f1c6f4d11';
const CUSTOMER = {
  id: '8a3f6c1e-2f55-4c0b-8d0e-5b1c0c7a9e21',
  role: UserRole.CUSTOMER,
  email: 'customer@example.com',
  fullName: 'Customer',
};
const OTHER_CUSTOMER = { ...CUSTOMER, id: '1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed' };
const ADMIN = { ...CUSTOMER, id: '6ec0bd7f-11c0-43da-975e-2a8ad9ebae0b', role: UserRole.ADMIN };

const PAID_SESSION: StripeCheckoutSession = {
  id: 'cs_test_paid',
  status: 'complete',
  isPaid: true,
  amountCents: 150_000,
  currency: 'CZK',
  paymentIntentId: 'pi_paid',
  url: null,
  metadata: { reservationId: RESERVATION_ID, userId: CUSTOMER.id },
};

interface FixtureOptions {
  readonly isEnabled?: boolean;
  readonly isWebhookEnabled?: boolean;
  readonly session?: StripeCheckoutSession;
  readonly result?: GatewayPaymentResult;
  readonly webhookSessionId?: string | null;
}

async function fixture(options: FixtureOptions = {}) {
  const created: CreateCheckoutSessionInput[] = [];
  const recorded: CollectedGatewayPayment[] = [];
  const refunds: { paymentIntentId: string; amountCents: number; idempotencyKey: string }[] = [];
  const module = await Test.createTestingModule({
    providers: [
      CardCheckoutService,
      {
        provide: PaymentsService,
        useValue: {
          assertCardPaymentCollectable: async (input: { amount: number }) => ({
            id: RESERVATION_ID,
            reservationNumber: 'HZ-42',
            currency: 'CZK',
            amountCents: Math.round(input.amount * 100),
          }),
          recordGatewayPayment: async (collected: CollectedGatewayPayment) => {
            recorded.push(collected);
            return options.result ?? { status: 'recorded', payment: { id: 'payment' } };
          },
        },
      },
      {
        provide: StripeCheckoutService,
        useValue: {
          isEnabled: () => options.isEnabled ?? true,
          isWebhookEnabled: () => options.isWebhookEnabled ?? true,
          createSession: async (input: CreateCheckoutSessionInput) => {
            created.push(input);
            return { ...PAID_SESSION, status: 'open', isPaid: false, url: 'https://pay.test/c' };
          },
          getSession: async (id: string) => {
            if (id === 'cs_test_missing') throw new NotFoundException();
            return options.session ?? PAID_SESSION;
          },
          refundPayment: async (
            paymentIntentId: string,
            amountCents: number,
            idempotencyKey: string,
          ) => {
            refunds.push({ paymentIntentId, amountCents, idempotencyKey });
            return 're_1';
          },
          readPaidCheckoutSessionId: () =>
            options.webhookSessionId === undefined ? PAID_SESSION.id : options.webhookSessionId,
        },
      },
      { provide: UserWriteRateLimiter, useValue: { assertAllowed: async () => undefined } },
      {
        provide: ConfigService,
        useValue: new ConfigService({
          CORS_ORIGIN: 'http://localhost:5173,https://hurtz.example.com',
        }),
      },
    ],
  }).compile();
  return { service: module.get(CardCheckoutService), created, recorded, refunds };
}

describe('CardCheckoutService', () => {
  it('reports which gateway takes card payments', async () => {
    assert.equal((await fixture()).service.getGateway().gateway, CardGateway.STRIPE);
    assert.equal(
      (await fixture({ isEnabled: false })).service.getGateway().gateway,
      CardGateway.SIMULATION,
    );
  });

  it('opens a checkout for the validated amount and returns to a trusted origin', async () => {
    const { service, created } = await fixture();
    const input = { reservationId: RESERVATION_ID, amount: 1500, returnPath: '/reservations/x' };
    const response = await service.createSession(input, CUSTOMER, 'https://hurtz.example.com');
    assert.equal(response.url, 'https://pay.test/c');
    assert.equal(created[0]?.amountCents, 150_000);
    assert.equal(created[0]?.currency, 'CZK');
    assert.equal(created[0]?.productName, 'Hurtz rental HZ-42');
    assert.deepEqual(created[0]?.metadata, { reservationId: RESERVATION_ID, userId: CUSTOMER.id });
    assert.equal(
      created[0]?.successUrl,
      'https://hurtz.example.com/reservations/x?checkout=success&session_id={CHECKOUT_SESSION_ID}',
    );
    assert.equal(
      created[0]?.cancelUrl,
      'https://hurtz.example.com/reservations/x?checkout=cancelled',
    );

    // An origin outside the configured list is never used as the return address.
    await service.createSession(input, CUSTOMER, 'https://evil.example');
    assert.ok(created[1]?.successUrl.startsWith('http://localhost:5173/reservations/x?'));
  });

  it('refuses a checkout while the gateway is not configured', async () => {
    const { service } = await fixture({ isEnabled: false });
    await assert.rejects(
      service.createSession(
        { reservationId: RESERVATION_ID, amount: 1, returnPath: '/reservations' },
        CUSTOMER,
        undefined,
      ),
      ConflictException,
    );
  });

  it('books a paid checkout with the amount Stripe reports, not one from the browser', async () => {
    const { service, recorded, refunds } = await fixture();
    const result = await service.confirm(PAID_SESSION.id, CUSTOMER);
    assert.equal(result.status, CheckoutSessionStatus.PAID);
    assert.deepEqual(recorded, [
      {
        reservationId: RESERVATION_ID,
        amountCents: 150_000,
        currency: 'CZK',
        provider: 'STRIPE',
        providerReference: 'pi_paid',
        actorUserId: CUSTOMER.id,
      },
    ]);
    assert.equal(refunds.length, 0);
  });

  it('hides a checkout from everyone but its owner and staff', async () => {
    const { service, recorded } = await fixture();
    await assert.rejects(service.confirm(PAID_SESSION.id, OTHER_CUSTOMER), NotFoundException);
    await assert.rejects(service.confirm('cs_test_missing', CUSTOMER), NotFoundException);
    assert.equal(recorded.length, 0);
    assert.equal((await service.confirm(PAID_SESSION.id, ADMIN)).status, 'PAID');
  });

  it('records nothing for an unfinished or expired checkout', async () => {
    const open = await fixture({
      session: { ...PAID_SESSION, status: 'open', isPaid: false, paymentIntentId: null },
    });
    assert.equal((await open.service.confirm(PAID_SESSION.id, CUSTOMER)).status, 'OPEN');
    const expired = await fixture({
      session: { ...PAID_SESSION, status: 'expired', isPaid: false, paymentIntentId: null },
    });
    assert.equal((await expired.service.confirm(PAID_SESSION.id, CUSTOMER)).status, 'EXPIRED');
    assert.equal(open.recorded.length + expired.recorded.length, 0);
  });

  it('sends the money back when the payment can no longer be booked', async () => {
    const { service, refunds } = await fixture({ result: { status: 'rejected' } });
    const result = await service.confirm(PAID_SESSION.id, CUSTOMER);
    assert.equal(result.status, CheckoutSessionStatus.REFUNDED);
    assert.equal(result.payment, null);
    assert.deepEqual(refunds, [
      {
        paymentIntentId: 'pi_paid',
        amountCents: 150_000,
        idempotencyKey: 'hurtz-unbookable-pi_paid',
      },
    ]);
  });

  it('books a checkout announced by a signed webhook', async () => {
    const { service, recorded } = await fixture();
    await service.handleWebhook(Buffer.from('{}'), 't=1,v1=signature');
    assert.equal(recorded[0]?.providerReference, 'pi_paid');
  });

  it('ignores webhook events and checkouts that are not its own', async () => {
    const unrelatedEvent = await fixture({ webhookSessionId: null });
    await unrelatedEvent.service.handleWebhook(Buffer.from('{}'), 't=1,v1=signature');
    const foreignCheckout = await fixture({ session: { ...PAID_SESSION, metadata: {} } });
    await foreignCheckout.service.handleWebhook(Buffer.from('{}'), 't=1,v1=signature');
    assert.equal(unrelatedEvent.recorded.length + foreignCheckout.recorded.length, 0);

    const disabled = await fixture({ isWebhookEnabled: false });
    await assert.rejects(
      disabled.service.handleWebhook(Buffer.from('{}'), undefined),
      NotFoundException,
    );
  });
});
