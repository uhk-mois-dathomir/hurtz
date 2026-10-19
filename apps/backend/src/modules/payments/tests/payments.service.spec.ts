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
          getPaymentContext: async () => ({ currency: 'CZK', canCollectPayment: true }),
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
  it('rejects collecting a historical pending deposit and allows marking it failed', async () => {
    const { service, payment } = await fixture();
    payment.kind = PaymentKind.DEPOSIT;
    payment.status = PaymentStatus.PENDING;
    payment.paidAt = null;
    await assert.rejects(
      service.setStatus('original', PaymentStatus.PAID, 'admin'),
      ConflictException,
    );
    assert.equal(payment.status, PaymentStatus.PENDING);
    assert.equal(payment.paidAt, null);
    assert.equal(
      (await service.setStatus('original', PaymentStatus.FAILED, 'admin')).status,
      PaymentStatus.FAILED,
    );
  });
  it('allows refunding a historical paid deposit', async () => {
    const { service, payment } = await fixture();
    payment.kind = PaymentKind.DEPOSIT;
    assert.equal((await service.refund('original', 0.2, 'admin')).kind, PaymentKind.REFUND);
  });
  it('uses integer cents for partial refund limits', async () => {
    const { service } = await fixture();
    assert.equal((await service.refund('original', 0.2, 'admin')).amount, 0.2);
    await assert.rejects(service.refund('original', 0.21, 'admin'), ConflictException);
    await assert.rejects(service.refund('original', 0.001, 'admin'), BadRequestException);
  });
  it('rejects unpaid sources and refunds of refunds', async () => {
    const { service, payment } = await fixture();
    payment.status = PaymentStatus.PENDING;
    await assert.rejects(service.refund('original', 0.1, 'admin'), ConflictException);
    payment.status = PaymentStatus.PAID;
    payment.kind = PaymentKind.REFUND;
    await assert.rejects(service.refund('original', 0.1, 'admin'), ConflictException);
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
