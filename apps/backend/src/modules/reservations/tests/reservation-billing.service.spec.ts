import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource, EntityManager } from 'typeorm';
import { AuditService } from '../../audit/services/audit.service';
import { UserRole } from '../../auth/entities/user.entity';
import { ReservationsService } from '../services/reservations.service';
import { ReservationBillingService } from '../services/reservation-billing.service';
import { ReservationChargesRepository } from '../repositories/reservation-charges.repository';
import { ReservationChargeKind } from '../entities/reservation-charge.entity';

async function fixture(canCollectPayment = true): Promise<ReservationBillingService> {
  const manager = new EntityManager(new DataSource({ type: 'postgres' }));
  const module = await Test.createTestingModule({
    providers: [
      ReservationBillingService,
      {
        provide: DataSource,
        useValue: {
          transaction: (run: (manager: EntityManager) => Promise<unknown>) => run(manager),
        },
      },
      {
        provide: ReservationsService,
        useValue: {
          getPaymentContext: async () => ({
            canCollectPayment,
            currency: 'CZK',
            totalPrice: 0.1,
            depositAmountSnapshot: 5000,
          }),
          getByCustomerId: async () => {
            throw new NotFoundException('Reservation not found');
          },
        },
      },
      { provide: ReservationChargesRepository, useValue: { total: async () => 0.2 } },
      { provide: AuditService, useValue: { record: async () => undefined } },
    ],
  }).compile();
  return module.get(ReservationBillingService);
}
describe('ReservationBillingService', () => {
  it('keeps the agreed deposit separate from the exact rental balance', async () => {
    const service = await fixture();
    const manager = new EntityManager(new DataSource({ type: 'postgres' }));
    const context = await service.getContext('booking', manager);
    assert.equal(context.totalDue, 0.3);
    assert.equal(context.depositAmount, 5000);
  });
  it('rejects charges on closed bookings and invalid decimal amounts', async () => {
    const service = await fixture(false);
    const input = { kind: ReservationChargeKind.FUEL, amount: 100, description: 'Missing fuel' };
    await assert.rejects(service.create('booking', input, 'admin'), ConflictException);
    await assert.rejects(
      service.create('booking', { ...input, amount: 0.001 }, 'admin'),
      BadRequestException,
    );
  });
  it('checks ownership before revealing charges', async () => {
    const service = await fixture();
    await assert.rejects(
      service.list('booking', {
        id: 'other',
        email: 'other@example.com',
        fullName: 'Other',
        role: UserRole.CUSTOMER,
      }),
      NotFoundException,
    );
  });
});
