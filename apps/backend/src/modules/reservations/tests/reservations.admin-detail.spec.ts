import { TransactionHost } from '@nestjs-cls/transactional';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';

import { NestRateLimiter } from '../../../common/security/nestjs-rate-limiter';
import { FixedWindowRateLimiter } from '../../../common/security/rate-limit-test-helper';
import { UserWriteRateLimiter } from '../../../common/security/user-write-rate-limiter';
import { createTestTransactionHost } from '../../../common/testing/transaction-host';
import { AuditService } from '../../audit/services/audit.service';
import { BranchesService } from '../../branches/services/branches.service';
import { CustomersService } from '../../customers/services/customers.service';
import {
  FuelType,
  Transmission,
  VehicleCategory,
  VehicleStatus,
} from '../../vehicles/entities/vehicle.entity';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { ReservationStatus } from '../entities/reservation.entity';
import { ReservationsRepository } from '../repositories/reservations.repository';
import { VehicleBlocksRepository } from '../repositories/vehicle-blocks.repository';
import { RentalLifecycleService } from '../services/rental-lifecycle.service';
import { ReservationChangeService } from '../services/reservation-change.service';
import { ReservationQuoteService } from '../services/reservation-quote.service';
import { ReservationsService } from '../services/reservations.service';
import { VehicleBlocksService } from '../services/vehicle-blocks.service';

const OWNER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RESERVATION_ID = '33333333-3333-4333-8333-333333333333';

const vehicle = {
  id: '11111111-1111-4111-8111-111111111111',
  make: 'Skoda',
  model: 'Octavia',
  category: VehicleCategory.COMPACT,
  transmission: Transmission.AUTOMATIC,
  fuelType: FuelType.DIESEL,
  seats: 5,
  dailyRate: 1290,
  currency: 'CZK',
  status: VehicleStatus.AVAILABLE,
  odometerKm: 10_000,
  branchId: '22222222-2222-4222-8222-222222222222',
  branchName: 'Hradec Kralove',
  latitude: 50.2,
  longitude: 15.8,
};

const reservation = {
  id: RESERVATION_ID,
  customerUserId: OWNER_ID,
  vehicle,
  customerName: 'Customer',
  customerEmail: 'customer@example.com',
  startAt: new Date('2026-11-01T09:00:00.000Z'),
  endAt: new Date('2026-11-02T09:00:00.000Z'),
  dailyRateSnapshot: 1290,
  rentalDays: 1,
  currency: 'CZK',
  totalPrice: 1290,
  status: ReservationStatus.CONFIRMED,
  pickupAt: null,
  pickupOdometerKm: null,
  returnAt: null,
  returnOdometerKm: null,
};

async function createService(findById: () => Promise<unknown>): Promise<ReservationsService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      ReservationsService,
      ReservationQuoteService,
      ReservationChangeService,
      RentalLifecycleService,
      VehicleBlocksService,
      { provide: ConfigService, useValue: { getOrThrow: () => 'Europe/Prague' } },
      { provide: AuditService, useValue: { record: async () => undefined } },
      { provide: NestRateLimiter, useValue: new FixedWindowRateLimiter() },
      UserWriteRateLimiter,
      { provide: CustomersService, useValue: {} },
      { provide: TransactionHost, useValue: createTestTransactionHost({}) },
      { provide: ReservationsRepository, useValue: { findById } },
      { provide: VehiclesService, useValue: {} },
      { provide: BranchesService, useValue: {} },
      { provide: VehicleBlocksRepository, useValue: {} },
    ],
  }).compile();
  return moduleRef.get(ReservationsService);
}

describe('ReservationsService admin detail', () => {
  it('returns a reservation that belongs to another customer', async () => {
    const service = await createService(async () => reservation);

    const found = await service.getForAdmin(RESERVATION_ID);

    assert.equal(found.id, RESERVATION_ID);
    // The owning account lets the back office open the driver profile before pick-up.
    assert.equal(found.customerUserId, OWNER_ID);
  });

  it('rejects an unknown reservation', async () => {
    const service = await createService(async () => null);

    await assert.rejects(() => service.getForAdmin(RESERVATION_ID), NotFoundException);
  });
});
