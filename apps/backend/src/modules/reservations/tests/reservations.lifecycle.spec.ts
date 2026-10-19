import { TransactionHost } from '@nestjs-cls/transactional';
import { createTestTransactionHost } from '../../../common/testing/transaction-host';
import { PostgresRateLimiter } from '../../../common/security/postgres-rate-limiter';
import { FixedWindowRateLimiter } from '../../../common/security/rate-limit';
import { CustomersService } from '../../customers/services/customers.service';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { BranchesService } from '../../branches/services/branches.service';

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
import { ReservationsService } from '../services/reservations.service';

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
  branchName: 'Hradec Kralove',
  latitude: 50.2,
  longitude: 15.8,
};

function createReservation() {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    vehicleId: vehicle.id,
    vehicle: { ...vehicle },
    customerUserId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    customerName: 'Dominik',
    customerEmail: 'dominik@example.com',
    startAt: new Date(Date.now() - 60_000),
    endAt: new Date(Date.now() + 86_400_000),
    dailyRateSnapshot: 1290,
    rentalDays: 2,
    currency: 'CZK',
    totalPrice: 2580,
    status: ReservationStatus.CONFIRMED,
    pickupAt: null as Date | null,
    pickupOdometerKm: null as number | null,
    returnAt: null as Date | null,
    returnOdometerKm: null as number | null,
    createdAt: new Date(),
  };
}

describe('ReservationsService rental lifecycle', () => {
  it('picks up a confirmed reservation and delegates vehicle checkout', async () => {
    const reservation = createReservation();
    let checkoutOdometer: number | undefined;

    const moduleRef = await Test.createTestingModule({
      providers: [
        ReservationsService,
        { provide: PostgresRateLimiter, useValue: new FixedWindowRateLimiter() },
        { provide: CustomersService, useValue: { assertCanDrive: async () => undefined } },
        {
          provide: BranchesService,
          useValue: {
            assertActive: async () => undefined,
            assertOpenAt: () => undefined,
            getActiveById: async () => ({ id: 'branch', name: 'Branch' }),
          },
        },
        { provide: VehicleBlocksRepository, useValue: { hasOverlap: async () => false } },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (callback: (manager: object) => Promise<void>) => callback({}),
          }),
        },
        {
          provide: VehiclesService,
          useValue: {
            checkOutForRental: async (_vehicleId: string, odometerKm: number) => {
              checkoutOdometer = odometerKm;
              reservation.vehicle.status = VehicleStatus.RENTED;
              reservation.vehicle.odometerKm = odometerKm;
            },
          },
        },
        {
          provide: ReservationsRepository,
          useValue: {
            findByIdForUpdate: async () => reservation,
            findPreviousReturnBranch: async () => null,
            hasFollowingBranchConflict: async () => false,
            save: async () => reservation,
            findById: async () => reservation,
          },
        },
      ],
    }).compile();

    const service = moduleRef.get(ReservationsService);
    const result = await service.pickupForAdmin(reservation.id, {
      odometerKm: 10_100,
    });

    assert.equal(checkoutOdometer, 10_100);
    assert.equal(result.pickupOdometerKm, 10_100);
    assert.ok(result.pickupAt instanceof Date);
  });

  it('rejects a return odometer below the pickup odometer', async () => {
    const reservation = createReservation();
    reservation.pickupAt = new Date(Date.now() - 30_000);
    reservation.pickupOdometerKm = 10_100;

    const moduleRef = await Test.createTestingModule({
      providers: [
        ReservationsService,
        { provide: PostgresRateLimiter, useValue: new FixedWindowRateLimiter() },
        { provide: CustomersService, useValue: { assertCanDrive: async () => undefined } },
        {
          provide: BranchesService,
          useValue: {
            assertActive: async () => undefined,
            assertOpenAt: () => undefined,
            getActiveById: async () => ({ id: 'branch', name: 'Branch' }),
          },
        },
        { provide: VehicleBlocksRepository, useValue: { hasOverlap: async () => false } },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (callback: (manager: object) => Promise<void>) => callback({}),
          }),
        },
        { provide: VehiclesService, useValue: {} },
        {
          provide: ReservationsRepository,
          useValue: {
            findByIdForUpdate: async () => reservation,
            findPreviousReturnBranch: async () => null,
            hasFollowingBranchConflict: async () => false,
          },
        },
      ],
    }).compile();

    const service = moduleRef.get(ReservationsService);

    await assert.rejects(
      () => service.returnForAdmin(reservation.id, { odometerKm: 10_099 }),
      BadRequestException,
    );
  });
});
