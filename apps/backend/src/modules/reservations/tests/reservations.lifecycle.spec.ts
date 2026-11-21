import { TransactionHost } from '@nestjs-cls/transactional';
import { createTestTransactionHost } from '../../../common/testing/transaction-host';
import { NestRateLimiter } from '../../../common/security/nestjs-rate-limiter';
import { FixedWindowRateLimiter } from '../../../common/security/rate-limit-test-helper';
import { UserWriteRateLimiter } from '../../../common/security/user-write-rate-limiter';
import { CustomersService } from '../../customers/services/customers.service';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AuditService } from '../../audit/services/audit.service';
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
import { RentalLifecycleService } from '../services/rental-lifecycle.service';
import { ReservationChangeService } from '../services/reservation-change.service';
import { ReservationQuoteService } from '../services/reservation-quote.service';
import { ReservationsService } from '../services/reservations.service';
import { VehicleBlocksService } from '../services/vehicle-blocks.service';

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
    pickupBranchId: 'branch',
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
        ReservationQuoteService,
        ReservationChangeService,
        RentalLifecycleService,
        VehicleBlocksService,
        { provide: ConfigService, useValue: { getOrThrow: () => 'Europe/Prague' } },
        { provide: AuditService, useValue: { record: async () => undefined } },
        { provide: NestRateLimiter, useValue: new FixedWindowRateLimiter() },
        UserWriteRateLimiter,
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

    const service = moduleRef.get(RentalLifecycleService);
    const result = await service.pickupForAdmin(reservation.id, {
      odometerKm: 10_100,
    });

    assert.equal(checkoutOdometer, 10_100);
    assert.equal(result.pickupOdometerKm, 10_100);
    assert.ok(result.pickupAt instanceof Date);
  });

  it('allows a 3-hour early pickup but rejects excessive lead time and blocked intervals', async () => {
    const cases = [
      { hours: 3, overlap: false, maintenance: false, allowed: true },
      { hours: 13, overlap: false, maintenance: false, allowed: false },
      { hours: 3, overlap: true, maintenance: false, allowed: false },
      { hours: 3, overlap: false, maintenance: true, allowed: false },
    ];
    for (const scenario of cases) {
      const reservation = createReservation();
      reservation.startAt = new Date(Date.now() + scenario.hours * 60 * 60 * 1000);
      let locked = false;
      let checkedOut = false;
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
          { provide: CustomersService, useValue: { assertCanDrive: async () => undefined } },
          {
            provide: BranchesService,
            useValue: {
              assertOpenAt: () => undefined,
              getActiveById: async () => ({ id: 'branch', name: 'Branch' }),
            },
          },
          {
            provide: VehicleBlocksRepository,
            useValue: { hasOverlap: async () => scenario.maintenance },
          },
          {
            provide: TransactionHost,
            useValue: createTestTransactionHost({
              transaction: async (callback: (manager: object) => Promise<void>) => callback({}),
            }),
          },
          {
            provide: VehiclesService,
            useValue: {
              getReservationVehicleForUpdate: async () => {
                locked = true;
              },
              checkOutForRental: async () => {
                assert.equal(locked, true);
                checkedOut = true;
              },
            },
          },
          {
            provide: ReservationsRepository,
            useValue: {
              findByIdForUpdate: async () => reservation,
              hasOverlap: async () => scenario.overlap,
              save: async () => reservation,
              findById: async () => reservation,
            },
          },
        ],
      }).compile();
      const pending = moduleRef
        .get(RentalLifecycleService)
        .pickupForAdmin(reservation.id, { odometerKm: 10_100 });
      if (scenario.allowed) {
        assert.ok((await pending).pickupAt instanceof Date);
        assert.equal(checkedOut, true);
      } else {
        await assert.rejects(pending, ConflictException);
        assert.equal(checkedOut, false);
      }
    }
  });
  it('rejects a return odometer below the pickup odometer', async () => {
    const reservation = createReservation();
    reservation.pickupAt = new Date(Date.now() - 30_000);
    reservation.pickupOdometerKm = 10_100;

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

    const service = moduleRef.get(RentalLifecycleService);

    await assert.rejects(
      () => service.returnForAdmin(reservation.id, { odometerKm: 10_099 }),
      BadRequestException,
    );
  });
});
