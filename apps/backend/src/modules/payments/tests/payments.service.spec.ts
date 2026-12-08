import { TransactionHost } from '@nestjs-cls/transactional';
import { createTestTransactionHost } from '../../../common/testing/transaction-host';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource, EntityManager } from 'typeorm';
import { AuditService } from '../../audit/services/audit.service';
import { UserWriteRateLimiter } from '../../../common/security/user-write-rate-limiter';
import { ReservationStatus } from '../../reservations/entities/reservation.entity';
import {
  calculateReservationBalance,
  isRentDue,
} from '../../reservations/domain/reservation-balance';
import { ReservationsService } from '../../reservations/services/reservations.service';
import { StripeCheckoutService } from '../../../integrations/stripe/services/stripe-checkout.service';
import { UserRole } from '../../auth/entities/user.entity';
import {
  Payment,
  PaymentKind,
  PaymentMethod,
  PaymentProvider,
  PaymentStatus,
} from '../entities/payment.entity';
import { PaymentsRepository } from '../repositories/payments.repository';
import { PaymentsService } from '../services/payments.service';

interface FixtureOptions {
  readonly status?: ReservationStatus;
  readonly pickupAt?: Date | null;
  readonly endAt?: Date;
  readonly customerUserId?: string;
  readonly ledger?: { paidCents: number; refundedCents: number };
  readonly isStripeEnabled?: boolean;
}

interface GatewayRefundCall {
  readonly paymentIntentId: string;
  readonly amountCents: number;
  readonly idempotencyKey: string;
}

interface Fixture {
  readonly service: PaymentsService;
  readonly payment: Payment;
  readonly inserted: Payment[];
  readonly gatewayRefunds: GatewayRefundCall[];
}

const ADMIN = { id: 'admin', role: UserRole.ADMIN, email: 'admin@example.com', fullName: 'Admin' };

function hasCode(code: string): (error: unknown) => boolean {
  return (error) =>
    error instanceof ConflictException && (error.getResponse() as { code?: string }).code === code;
}

const CUSTOMER = {
  id: 'customer',
  role: UserRole.CUSTOMER,
  email: 'customer@example.com',
  fullName: 'Customer',
};

async function fixture(options: FixtureOptions = {}): Promise<Fixture> {
  const inserted: Payment[] = [];
  const gatewayRefunds: GatewayRefundCall[] = [];
  const status = options.status ?? ReservationStatus.CONFIRMED;
  const pickupAt = options.pickupAt ?? null;
  const endAt = options.endAt ?? new Date(Date.now() + 86_400_000);
  const context = {
    id: 'booking',
    reservationNumber: 'HZ-1',
    customerUserId: options.customerUserId ?? CUSTOMER.id,
    status,
    pickupAt,
    endAt,
    currency: 'CZK',
    totalPrice: 1,
    bookedTotalPrice: 1.5,
    canCollectPayment: isRentDue({ status, pickupAt, endAt }),
  };
  const manager = new EntityManager(new DataSource({ type: 'postgres' }));
  const payment = Object.assign(new Payment(), {
    id: 'original',
    reservationId: 'booking',
    kind: PaymentKind.RENTAL,
    status: PaymentStatus.PAID,
    amount: 0.3,
    currency: 'CZK',
    method: PaymentMethod.CARD,
    originalPaymentId: null,
    paidAt: new Date(),
    recordedBy: 'admin',
    provider: null,
    providerReference: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  const module = await Test.createTestingModule({
    providers: [
      PaymentsService,
      {
        provide: TransactionHost,
        useValue: createTestTransactionHost({
          transaction: (run: (manager: EntityManager) => Promise<unknown>) => run(manager),
        }),
      },
      {
        provide: ReservationsService,
        useValue: {
          getPaymentContext: async () => context,
          getPaymentContextForCustomer: async (_id: string, customerUserId: string) => {
            if (customerUserId !== context.customerUserId) {
              throw new NotFoundException('Reservation not found');
            }
            return context;
          },
          calculateBalance: (input: typeof context, paidCents: number) =>
            calculateReservationBalance({ ...input, paidCents }),
          getByCustomerId: async () => {
            throw new NotFoundException('Reservation not found');
          },
        },
      },
      {
        provide: PaymentsRepository,
        useValue: {
          findById: async () => payment,
          findForUpdate: async () => payment,
          findByProviderReference: async (_provider: PaymentProvider, reference: string) =>
            inserted.find((candidate) => candidate.providerReference === reference) ?? null,
          save: async (value: Payment) => value,
          refundedAmount: async () => 0.1,
          insertVoid: async (refundPaymentId: string, recordedBy: string) => ({
            refundPaymentId,
            recordedBy,
            createdAt: new Date(),
          }),
          rentalPaidCents: async () => 10,
          ledgerTotalsCents: async () => options.ledger ?? { paidCents: 10, refundedCents: 0 },
          insert: async (value: Omit<Payment, 'id' | 'createdAt' | 'updatedAt'>) => {
            const created = Object.assign(new Payment(), value, {
              id: 'refund',
              createdAt: new Date(),
              updatedAt: new Date(),
            });
            inserted.push(created);
            return created;
          },
        },
      },
      { provide: AuditService, useValue: { record: async () => undefined } },
      { provide: UserWriteRateLimiter, useValue: { assertAllowed: async () => undefined } },
      {
        provide: StripeCheckoutService,
        useValue: {
          isEnabled: () => options.isStripeEnabled ?? false,
          refundPayment: async (
            paymentIntentId: string,
            amountCents: number,
            idempotencyKey: string,
          ) => {
            gatewayRefunds.push({ paymentIntentId, amountCents, idempotencyKey });
            return `re_${gatewayRefunds.length}`;
          },
        },
      },
    ],
  }).compile();
  return { service: module.get(PaymentsService), payment, inserted, gatewayRefunds };
}
describe('PaymentsService', () => {
  it('records an idempotent correction without mutating the paid refund', async () => {
    const { service, payment } = await fixture();
    payment.kind = PaymentKind.REFUND;
    payment.originalPaymentId = 'rental-original';
    const originalPaidAt = payment.paidAt;
    const result = await service.voidRefund(payment.id, 'admin');
    assert.equal(result.status, 'VOIDED');
    assert.ok(result.voidedAt);
    assert.equal(payment.status, PaymentStatus.PAID);
    assert.equal(payment.paidAt, originalPaidAt);
    assert.equal((await service.voidRefund(payment.id, 'admin')).voidedAt, result.voidedAt);
  });
  it('rejects corrections of ordinary payments', async () => {
    const { service, payment } = await fixture();
    await assert.rejects(service.voidRefund(payment.id, 'admin'), ConflictException);
  });
  it('uses integer cents for partial refund limits', async () => {
    const { service } = await fixture();
    assert.equal((await service.refund('original', 0.2, 'admin')).amount, 0.2);
    await assert.rejects(service.refund('original', 0.21, 'admin'), ConflictException);
    await assert.rejects(
      service.refund('original', 0.001, 'admin'),
      (error: unknown) =>
        error instanceof BadRequestException &&
        (error.getResponse() as { code?: string }).code === 'PAYMENT_INVALID_AMOUNT',
    );
    await assert.rejects(
      service.refund('original', 0, 'admin'),
      (error: unknown) =>
        error instanceof BadRequestException &&
        (error.getResponse() as { code?: string }).code === 'PAYMENT_INVALID_AMOUNT',
    );
    await assert.rejects(
      service.refund('original', 100_000_000, 'admin'),
      (error: unknown) =>
        error instanceof BadRequestException &&
        (error.getResponse() as { code?: string }).code === 'PAYMENT_INVALID_AMOUNT',
    );
  });
  it('rejects unpaid sources and refunds of refunds', async () => {
    const { service, payment } = await fixture();
    payment.status = PaymentStatus.PENDING;
    await assert.rejects(service.refund('original', 0.1, 'admin'), ConflictException);
    payment.status = PaymentStatus.PAID;
    payment.kind = PaymentKind.REFUND;
    await assert.rejects(service.refund('original', 0.1, 'admin'), ConflictException);
  });
  it('explains the remaining balance when a new payment is too high', async () => {
    const { service } = await fixture();
    await assert.rejects(
      service.create(
        {
          reservationId: 'booking',
          method: PaymentMethod.CASH,
          amount: 0.91,
        },
        'admin',
      ),
      (error: unknown) => error instanceof ConflictException && error.message.includes('0.90 CZK'),
    );
    assert.equal(
      (
        await service.create(
          {
            reservationId: 'booking',
            method: PaymentMethod.CASH,
            amount: 0.9,
          },
          'admin',
        )
      ).amount,
      0.9,
    );
  });
  it('rechecks the remaining balance when confirming a pending payment', async () => {
    const { service, payment } = await fixture();
    payment.status = PaymentStatus.PENDING;
    payment.amount = 0.91;
    await assert.rejects(
      service.setStatus('original', PaymentStatus.PAID, 'admin'),
      (error: unknown) => error instanceof ConflictException && error.message.includes('0.90 CZK'),
    );
    assert.equal(payment.status, PaymentStatus.PENDING);
  });
  it('checks reservation ownership before reading its payment ledger', async () => {
    const { service } = await fixture();
    await assert.rejects(
      service.list('booking', {
        id: 'other',
        role: UserRole.CUSTOMER,
        email: 'other@example.com',
        fullName: 'Other Customer',
      }),
      NotFoundException,
    );
  });
  it('records received cash immediately as paid', async () => {
    const { service, inserted } = await fixture();
    const payment = await service.create(
      { reservationId: 'booking', method: PaymentMethod.CASH, amount: 0.5 },
      'admin',
    );
    assert.equal(payment.status, PaymentStatus.PAID);
    assert.equal(inserted[0]?.kind, PaymentKind.RENTAL);
    assert.ok(inserted[0]?.paidAt);
  });
  it('lets a customer pay exactly the remaining balance of their own booking by card', async () => {
    const { service, inserted } = await fixture();
    const payment = await service.recordCardPayment(
      { reservationId: 'booking', amount: 0.9 },
      CUSTOMER,
    );
    assert.equal(payment.method, PaymentMethod.CARD);
    assert.equal(inserted[0]?.recordedBy, CUSTOMER.id);
    await assert.rejects(
      service.recordCardPayment({ reservationId: 'booking', amount: 0.5 }, CUSTOMER),
      (error: unknown) =>
        error instanceof ConflictException &&
        (error.getResponse() as { code?: string }).code === 'PAYMENT_AMOUNT_CHANGED',
    );
  });
  it('hides foreign bookings from customer card payments', async () => {
    const { service } = await fixture({ customerUserId: 'someone-else' });
    await assert.rejects(
      service.recordCardPayment({ reservationId: 'booking', amount: 0.9 }, CUSTOMER),
      NotFoundException,
    );
  });
  it('rejects payments for a cancelled booking', async () => {
    const { service } = await fixture({ status: ReservationStatus.CANCELLED });
    await assert.rejects(
      service.recordCardPayment({ reservationId: 'booking', amount: 0.9 }, CUSTOMER),
      (error: unknown) =>
        error instanceof ConflictException &&
        (error.getResponse() as { code?: string }).code === 'PAYMENT_RESERVATION_CLOSED',
    );
  });
  it('reports an overpayment after the price dropped', async () => {
    const { service } = await fixture({ ledger: { paidCents: 150, refundedCents: 20 } });
    const statement = await service.statement('booking', {
      id: 'admin',
      role: UserRole.ADMIN,
      email: 'admin@example.com',
      fullName: 'Admin',
    });
    assert.equal(statement.bookedPrice, 1.5);
    assert.equal(statement.priceChange, -0.5);
    assert.equal(statement.totalPaid, 1.5);
    assert.equal(statement.totalRefunded, 0.2);
    assert.equal(statement.paidAmount, 1.3);
    assert.equal(statement.overpaidAmount, 0.3);
    assert.equal(statement.remainingAmount, 0);
    assert.equal(statement.paymentStatus, 'OVERPAID');
    assert.equal(statement.canCollectPayment, false);
  });
  it('owes nothing for a cancelled booking, so every payment becomes refundable', async () => {
    const { service } = await fixture({
      status: ReservationStatus.CANCELLED,
      ledger: { paidCents: 100, refundedCents: 0 },
    });
    const statement = await service.statement('booking', {
      id: 'admin',
      role: UserRole.ADMIN,
      email: 'admin@example.com',
      fullName: 'Admin',
    });
    assert.equal(statement.amountDue, 0);
    assert.equal(statement.overpaidAmount, 1);
    assert.equal(statement.paymentStatus, 'OVERPAID');
  });
  it('rejects payments for an expired booking that was never picked up', async () => {
    const { service } = await fixture({
      status: ReservationStatus.CONFIRMED,
      pickupAt: null,
      endAt: new Date(Date.now() - 86_400_000),
      ledger: { paidCents: 0, refundedCents: 0 },
    });
    await assert.rejects(
      service.create({ reservationId: 'booking', amount: 1, method: PaymentMethod.CASH }, 'admin'),
      (error: unknown) =>
        error instanceof ConflictException &&
        (error.getResponse() as { code?: string }).code === 'PAYMENT_RESERVATION_CLOSED',
    );
    await assert.rejects(
      service.recordCardPayment({ reservationId: 'booking', amount: 1 }, CUSTOMER),
      (error: unknown) =>
        error instanceof ConflictException &&
        (error.getResponse() as { code?: string }).code === 'PAYMENT_RESERVATION_CLOSED',
    );
    const statement = await service.statement('booking', {
      id: 'admin',
      role: UserRole.ADMIN,
      email: 'admin@example.com',
      fullName: 'Admin',
    });
    assert.equal(statement.canCollectPayment, false);
    assert.equal(statement.paymentStatus, 'NOTHING_DUE');
    assert.equal(statement.amountDue, 0);
  });
  it('refuses the simulated card once the real gateway is configured', async () => {
    const { service, inserted } = await fixture({ isStripeEnabled: true });
    for (const user of [CUSTOMER, ADMIN]) {
      await assert.rejects(
        service.recordCardPayment({ reservationId: 'booking', amount: 0.9 }, user),
        hasCode('CARD_SIMULATION_DISABLED'),
      );
    }
    assert.equal(inserted.length, 0);
  });
  it('lets a customer start a card checkout only for the exact remaining balance', async () => {
    const { service } = await fixture({ isStripeEnabled: true });
    const accepted = await service.assertCardPaymentCollectable(
      { reservationId: 'booking', amount: 0.9 },
      CUSTOMER,
    );
    assert.equal(accepted.amountCents, 90);
    assert.equal(accepted.reservationNumber, 'HZ-1');
    await assert.rejects(
      service.assertCardPaymentCollectable({ reservationId: 'booking', amount: 0.5 }, CUSTOMER),
      hasCode('PAYMENT_AMOUNT_CHANGED'),
    );
    // Staff may take a partial amount, but never more than is still owed.
    await service.assertCardPaymentCollectable({ reservationId: 'booking', amount: 0.5 }, ADMIN);
    await assert.rejects(
      service.assertCardPaymentCollectable({ reservationId: 'booking', amount: 0.91 }, ADMIN),
      hasCode('PAYMENT_EXCEEDS_REMAINING'),
    );
  });
  it('books a gateway payment once however often its confirmation is replayed', async () => {
    const { service, inserted } = await fixture({ isStripeEnabled: true });
    const collected = {
      reservationId: 'booking',
      amountCents: 90,
      currency: 'CZK',
      provider: PaymentProvider.STRIPE,
      providerReference: 'pi_1',
      actorUserId: CUSTOMER.id,
    };
    const first = await service.recordGatewayPayment(collected);
    const replay = await service.recordGatewayPayment(collected);
    assert.equal(first.status, 'recorded');
    assert.equal(replay.status, 'recorded');
    assert.equal(inserted.length, 1);
    assert.equal(inserted[0]?.method, PaymentMethod.CARD);
    assert.equal(inserted[0]?.status, PaymentStatus.PAID);
    assert.equal(inserted[0]?.amount, 0.9);
    assert.equal(inserted[0]?.provider, PaymentProvider.STRIPE);
    assert.equal(inserted[0]?.providerReference, 'pi_1');
    assert.equal(inserted[0]?.recordedBy, CUSTOMER.id);
  });
  it('rejects collected money that no longer fits the booking', async () => {
    const collected = {
      reservationId: 'booking',
      amountCents: 91,
      currency: 'CZK',
      provider: PaymentProvider.STRIPE,
      providerReference: 'pi_2',
      actorUserId: CUSTOMER.id,
    };
    const overpaying = await fixture({ isStripeEnabled: true });
    assert.deepEqual(await overpaying.service.recordGatewayPayment(collected), {
      status: 'rejected',
    });
    assert.deepEqual(
      await overpaying.service.recordGatewayPayment({
        ...collected,
        amountCents: 90,
        currency: 'EUR',
      }),
      { status: 'rejected' },
    );
    const cancelled = await fixture({
      isStripeEnabled: true,
      status: ReservationStatus.CANCELLED,
    });
    assert.deepEqual(
      await cancelled.service.recordGatewayPayment({ ...collected, amountCents: 90 }),
      { status: 'rejected' },
    );
    assert.equal(overpaying.inserted.length + cancelled.inserted.length, 0);
  });
  it('sends a refund of a gateway payment back to the card before booking it', async () => {
    const { service, payment, inserted, gatewayRefunds } = await fixture({
      isStripeEnabled: true,
    });
    payment.provider = PaymentProvider.STRIPE;
    payment.providerReference = 'pi_original';
    const refund = await service.refund('original', 0.2, 'admin');
    assert.deepEqual(gatewayRefunds, [
      {
        paymentIntentId: 'pi_original',
        amountCents: 20,
        idempotencyKey: 'hurtz-refund-original-10-20',
      },
    ]);
    assert.equal(refund.kind, PaymentKind.REFUND);
    assert.equal(refund.provider, PaymentProvider.STRIPE);
    assert.equal(inserted[0]?.providerReference, 're_1');
    // A refund that does not fit never reaches the gateway.
    await assert.rejects(service.refund('original', 0.21, 'admin'), ConflictException);
    assert.equal(gatewayRefunds.length, 1);
  });
  it('never voids a refund the gateway already sent to the card', async () => {
    const { service, payment } = await fixture({ isStripeEnabled: true });
    payment.kind = PaymentKind.REFUND;
    payment.originalPaymentId = 'rental-original';
    payment.provider = PaymentProvider.STRIPE;
    payment.providerReference = 're_9';
    await assert.rejects(service.voidRefund(payment.id, 'admin'), hasCode('REFUND_VOID_GATEWAY'));
  });
});
