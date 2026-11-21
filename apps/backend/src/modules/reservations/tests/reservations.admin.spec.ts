import { TransactionHost } from '@nestjs-cls/transactional';
import { createTestTransactionHost } from '../../../common/testing/transaction-host';
import { NestRateLimiter } from '../../../common/security/nestjs-rate-limiter';
import { FixedWindowRateLimiter } from '../../../common/security/rate-limit-test-helper';
import { UserWriteRateLimiter } from '../../../common/security/user-write-rate-limiter';
import { CustomersService } from '../../customers/services/customers.service';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { BranchesService } from '../../branches/services/branches.service';
import { AuditService } from '../../audit/services/audit.service';
import { AuditSource } from '../../audit/entities/audit-log.entity';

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

function createReservation(startAt: Date) {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    vehicleId: vehicle.id,
    vehicle,
    customerUserId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    customerName: 'Dominik',
    customerEmail: 'dominik@example.com',
    startAt,
    endAt: new Date(startAt.getTime() + 86_400_000),
    dailyRateSnapshot: 1290,
    rentalDays: 1,
    currency: 'CZK',
    totalPrice: 1290,
    status: ReservationStatus.CONFIRMED,
    pickupAt: null,
    pickupOdometerKm: null,
    returnAt: null,
    returnOdometerKm: null,
    createdAt: new Date(),
  };
}

describe('ReservationsService admin operations', () => {
  it('marks a missed confirmed reservation as no-show after pickup time', async () => {
    const reservation = createReservation(new Date(Date.now() - 60_000));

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
            getActiveById: async (id: string) => ({ id, name: 'Branch' }),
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
            getReservationVehicleForUpdate: async () => ({ id: 'vehicle', branchId: 'branch' }),
          },
        },
        {
          provide: ReservationsRepository,
          useValue: {
            findByIdForUpdate: async () => reservation,
            findPreviousReturnBranch: async () => null,
            hasFollowingBranchConflict: async () => false,
            findById: async () => reservation,
            save: async () => reservation,
          },
        },
      ],
    }).compile();

    const service = moduleRef.get(RentalLifecycleService);
    const result = await service.markNoShowForAdmin(reservation.id);

    assert.equal(result.status, ReservationStatus.NO_SHOW);
  });

  it('rejects no-show before pickup time', async () => {
    const reservation = createReservation(new Date(Date.now() + 86_400_000));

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
            getActiveById: async (id: string) => ({ id, name: 'Branch' }),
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
            getReservationVehicleForUpdate: async () => ({ id: 'vehicle', branchId: 'branch' }),
          },
        },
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

    await assert.rejects(() => service.markNoShowForAdmin(reservation.id), ConflictException);
  });
});

describe('ReservationsService admin audit', () => {
  const actorUserId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  it('writes a no-show audit record in the same transaction', async () => {
    const reservation = createReservation(new Date(Date.now() - 60_000));
    const manager = {};
    const events: string[] = [];
    const auditEntries: Array<{
      source: AuditSource;
      action: string;
      actorUserId: string;
      entityId: string;
    }> = [];
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReservationsService,
        ReservationQuoteService,
        ReservationChangeService,
        RentalLifecycleService,
        VehicleBlocksService,
        { provide: ConfigService, useValue: { getOrThrow: () => 'Europe/Prague' } },
        { provide: NestRateLimiter, useValue: new FixedWindowRateLimiter() },
        UserWriteRateLimiter,
        { provide: CustomersService, useValue: { assertCanDrive: async () => undefined } },
        { provide: BranchesService, useValue: {} },
        { provide: VehicleBlocksRepository, useValue: {} },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (fn: (manager: object) => Promise<unknown>) => {
              events.push('begin');
              const result = await fn(manager);
              events.push('commit');
              return result;
            },
          }),
        },
        {
          provide: VehiclesService,
          useValue: {
            getReservationVehicleForUpdate: async () => ({ id: 'vehicle', branchId: 'branch' }),
          },
        },
        {
          provide: ReservationsRepository,
          useValue: {
            findByIdForUpdate: async () => reservation,
            findPreviousReturnBranch: async () => null,
            hasFollowingBranchConflict: async () => false,
            findById: async () => reservation,
            save: async () => {
              events.push('save');
              return reservation;
            },
          },
        },
        {
          provide: AuditService,
          useValue: {
            record: async (input: {
              source: AuditSource;
              action: string;
              actorUserId: string;
              entityId: string;
            }) => {
              assert.equal(TransactionHost.getInstance().tx, manager);
              auditEntries.push(input);
              events.push('audit');
            },
          },
        },
      ],
    }).compile();

    const result = await moduleRef
      .get(RentalLifecycleService)
      .markNoShowForAdmin(reservation.id, actorUserId);
    assert.equal(result.status, ReservationStatus.NO_SHOW);
    assert.deepEqual(events, ['begin', 'save', 'audit', 'commit']);
    assert.deepEqual(
      auditEntries.map(({ action, source, actorUserId: userId, entityId }) => ({
        action,
        source,
        actorUserId: userId,
        entityId,
      })),
      [
        {
          action: 'mark_reservation_no_show',
          source: AuditSource.REST,
          actorUserId,
          entityId: reservation.id,
        },
      ],
    );
  });

  it('rolls back a no-show when audit logging fails', async () => {
    const reservation = createReservation(new Date(Date.now() - 60_000));
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReservationsService,
        ReservationQuoteService,
        ReservationChangeService,
        RentalLifecycleService,
        VehicleBlocksService,
        { provide: ConfigService, useValue: { getOrThrow: () => 'Europe/Prague' } },
        { provide: NestRateLimiter, useValue: new FixedWindowRateLimiter() },
        UserWriteRateLimiter,
        { provide: CustomersService, useValue: { assertCanDrive: async () => undefined } },
        { provide: BranchesService, useValue: {} },
        { provide: VehicleBlocksRepository, useValue: {} },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (fn: (manager: object) => Promise<void>) => {
              const previousStatus = reservation.status;
              try {
                await fn({});
              } catch (error: unknown) {
                reservation.status = previousStatus;
                throw error;
              }
            },
          }),
        },
        {
          provide: VehiclesService,
          useValue: {
            getReservationVehicleForUpdate: async () => ({ id: 'vehicle', branchId: 'branch' }),
          },
        },
        {
          provide: ReservationsRepository,
          useValue: {
            findByIdForUpdate: async () => reservation,
            findPreviousReturnBranch: async () => null,
            hasFollowingBranchConflict: async () => false,
            save: async () => reservation,
          },
        },
        {
          provide: AuditService,
          useValue: {
            record: async () => {
              throw new Error('Audit unavailable');
            },
          },
        },
      ],
    }).compile();

    await assert.rejects(
      () => moduleRef.get(RentalLifecycleService).markNoShowForAdmin(reservation.id, actorUserId),
      /Audit unavailable/,
    );
    assert.equal(reservation.status, ReservationStatus.CONFIRMED);
  });
});
