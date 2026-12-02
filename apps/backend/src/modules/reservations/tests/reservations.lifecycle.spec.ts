import { TransactionHost } from '@nestjs-cls/transactional';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { createTestTransactionHost } from '../../../common/testing/transaction-host';
import { DEFAULT_BUSINESS_TIME_ZONE, getLocalDayBounds } from '../../../common/time/time-zone';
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
import { ReservationQuoteService } from '../services/reservation-quote.service';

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
        RentalLifecycleService,
        { provide: ReservationQuoteService, useValue: {} },
        { provide: AuditService, useValue: { record: async () => undefined } },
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
      documentsVerified: true,
    });

    assert.equal(checkoutOdometer, 10_100);
    assert.equal(result.pickupOdometerKm, 10_100);
    assert.ok(result.pickupAt instanceof Date);
  });

  it('allows same-day pickup before or after scheduled start, but rejects another day or blocked intervals', async () => {
    const now = new Date();
    const { start: todayStart, end: todayEnd } = getLocalDayBounds(now, DEFAULT_BUSINESS_TIME_ZONE);
    const sameDayLater = new Date(
      Math.min(now.getTime() + 3 * 60 * 60 * 1000, todayEnd.getTime() - 1000),
    );
    const sameDayEarlier = new Date(
      Math.max(now.getTime() - 60 * 60 * 1000, todayStart.getTime() + 1000),
    );
    const nextDayStart = new Date(todayEnd.getTime() + 60 * 60 * 1000);
    const previousDayStart = new Date(todayStart.getTime() - 60 * 60 * 1000);
    const cases = [
      { startAt: sameDayLater, overlap: false, maintenance: false, allowed: true },
      { startAt: sameDayEarlier, overlap: false, maintenance: false, allowed: true },
      { startAt: nextDayStart, overlap: false, maintenance: false, allowed: false },
      { startAt: previousDayStart, overlap: false, maintenance: false, allowed: false },
      { startAt: sameDayLater, overlap: true, maintenance: false, allowed: false },
      { startAt: sameDayLater, overlap: false, maintenance: true, allowed: false },
    ];
    for (const scenario of cases) {
      const reservation = createReservation();
      reservation.startAt = scenario.startAt;
      reservation.endAt = new Date(now.getTime() + 48 * 60 * 60 * 1000);
      let locked = false;
      let checkedOut = false;
      const moduleRef = await Test.createTestingModule({
        providers: [
          RentalLifecycleService,
          { provide: ReservationQuoteService, useValue: {} },
          { provide: AuditService, useValue: { record: async () => undefined } },
          { provide: CustomersService, useValue: { assertCanDrive: async () => undefined } },
          {
            provide: BranchesService,
            useValue: {
              assertOpenAt: () => undefined,
              getActiveById: async () => ({
                id: 'branch',
                name: 'Branch',
                timeZone: DEFAULT_BUSINESS_TIME_ZONE,
              }),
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
                if (scenario.startAt.getTime() > now.getTime()) {
                  assert.equal(locked, true);
                }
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
        .pickupForAdmin(reservation.id, { odometerKm: 10_100, documentsVerified: true });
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
        RentalLifecycleService,
        { provide: ReservationQuoteService, useValue: {} },
        { provide: AuditService, useValue: { record: async () => undefined } },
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
