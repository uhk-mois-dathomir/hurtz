import { TransactionHost } from '@nestjs-cls/transactional';
import { createTestTransactionHost } from '../../../common/testing/transaction-host';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource, EntityManager } from 'typeorm';
import { AuditService } from '../../audit/services/audit.service';
import { ReservationsService } from '../../reservations/services/reservations.service';
import { UserRole } from '../../auth/entities/user.entity';
import { Payment, PaymentKind, PaymentStatus, PaymentMethod } from '../entities/payment.entity';
import { PaymentsRepository } from '../repositories/payments.repository';
import { PaymentsService } from '../services/payments.service';

async function fixture(): Promise<{ service: PaymentsService; payment: Payment }> {
  const manager = new EntityManager(new DataSource({ type: 'postgres' }));
  const payment = Object.assign(new Payment(), {
    id: 'original',
    reservationId: 'booking',
    kind: PaymentKind.RENTAL,
    status: PaymentStatus.PAID,
    amount: 0.3,
    currency: 'CZK',
    method: PaymentMethod.SIMULATED,
    originalPaymentId: null,
    paidAt: new Date(),
    recordedBy: 'admin',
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
          getPaymentContext: async () => ({
            currency: 'CZK',
            totalPrice: 1,
            canCollectPayment: true,
          }),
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
          save: async (value: Payment) => value,
          refundedAmount: async () => 0.1,
          insertVoid: async (refundPaymentId: string, recordedBy: string) => ({
            refundPaymentId,
            recordedBy,
            createdAt: new Date(),
          }),
          rentalPaidCents: async () => 10,
          insert: async (value: Omit<Payment, 'id' | 'createdAt' | 'updatedAt'>) =>
            Object.assign(new Payment(), value, {
              id: 'refund',
              createdAt: new Date(),
              updatedAt: new Date(),
            }),
        },
      },
      { provide: AuditService, useValue: { record: async () => undefined } },
    ],
  }).compile();
  return { service: module.get(PaymentsService), payment };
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
          kind: PaymentKind.RENTAL,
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
            kind: PaymentKind.RENTAL,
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
});
