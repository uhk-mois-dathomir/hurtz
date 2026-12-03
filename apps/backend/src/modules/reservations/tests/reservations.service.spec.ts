import { UserRole } from '../../auth/entities/user.entity';
import { AuthService } from '../../auth/services/auth.service';
import { TransactionHost } from '@nestjs-cls/transactional';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { NestRateLimiter } from '../../../common/security/nestjs-rate-limiter';
import { FixedWindowRateLimiter } from '../../../common/security/rate-limit-test-helper';
import {
  UserWriteRateLimiter,
  WriteRateLimitException,
} from '../../../common/security/user-write-rate-limiter';
import { createTestTransactionHost } from '../../../common/testing/transaction-host';
import { AuditService } from '../../audit/services/audit.service';
import { BranchesService } from '../../branches/services/branches.service';
import {
  FuelType,
  Transmission,
  Vehicle,
  VehicleCategory,
  VehicleStatus,
} from '../../vehicles/entities/vehicle.entity';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { ReservationStatus } from '../entities/reservation.entity';
import { ReservationsRepository } from '../repositories/reservations.repository';
import { VehicleBlocksRepository } from '../repositories/vehicle-blocks.repository';
import { ReservationChangeService } from '../services/reservation-change.service';
import { ReservationQuoteService } from '../services/reservation-quote.service';
import { ReservationsService } from '../services/reservations.service';

const firstVehicle = Object.assign(new Vehicle(), {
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
  isActive: true,
  odometerKm: 10_000,
  branchId: '22222222-2222-4222-8222-222222222222',
  branchName: 'Hradec Kralove',
  latitude: 50.2,
  longitude: 15.8,
});

describe('ReservationsService', () => {
  it('returns a reservation only to its customer owner', async () => {
    const customerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const reservationId = '33333333-3333-4333-8333-333333333333';
    const reservation = {
      id: reservationId,
      customerUserId: customerId,
      vehicle: firstVehicle,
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
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReservationsService,
        { provide: AuthService, useValue: {} },
        { provide: ReservationQuoteService, useValue: {} },
        { provide: ConfigService, useValue: { getOrThrow: () => 'Europe/Prague' } },
        { provide: AuditService, useValue: { record: async () => undefined } },
        { provide: NestRateLimiter, useValue: new FixedWindowRateLimiter() },
        UserWriteRateLimiter,
        { provide: ReservationsRepository, useValue: { findById: async () => reservation } },
        { provide: VehiclesService, useValue: {} },
      ],
    }).compile();
    const service = moduleRef.get(ReservationsService);
    assert.equal((await service.getByCustomerId(reservationId, customerId)).id, reservationId);
    await assert.rejects(
      () => service.getByCustomerId(reservationId, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
      NotFoundException,
    );
  });

  it('delegates interval availability to the database-backed vehicle search', async () => {
    let searchCalled = false;

    const moduleRef = await Test.createTestingModule({
      providers: [
        ReservationsService,
        { provide: AuthService, useValue: {} },
        { provide: ReservationQuoteService, useValue: {} },
        { provide: ConfigService, useValue: { getOrThrow: () => 'Europe/Prague' } },
        { provide: AuditService, useValue: { record: async () => undefined } },
        { provide: NestRateLimiter, useValue: new FixedWindowRateLimiter() },
        UserWriteRateLimiter,
        {
          provide: VehiclesService,
          useValue: {
            searchAvailable: async () => {
              searchCalled = true;
              return [firstVehicle];
            },
          },
        },
        {
          provide: ReservationsRepository,
          useValue: {},
        },
      ],
    }).compile();

    const service = moduleRef.get(ReservationsService);
    const result = await service.findAvailableVehicles({
      page: 1,
      limit: 20,
      startAt: new Date(Date.now() + 2 * 86_400_000),
      endAt: new Date(Date.now() + 4 * 86_400_000),
    });

    assert.equal(searchCalled, true);
    assert.deepEqual(
      result.map((vehicle) => vehicle.id),
      [firstVehicle.id],
    );
  });

  it('cancels a future reservation owned by the supplied customer account', async () => {
    let savedStatus: ReservationStatus | undefined;

    const reservation = {
      id: '33333333-3333-4333-8333-333333333333',
      vehicleId: firstVehicle.id,
      vehicle: firstVehicle,
      customerUserId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      customerName: 'Dominik',
      customerEmail: 'dominik@example.com',
      startAt: new Date(Date.now() + 86_400_000),
      endAt: new Date(Date.now() + 2 * 86_400_000),
      dailyRateSnapshot: 1290,
      rentalDays: 2,
      currency: 'CZK',
      totalPrice: 2580,
      status: ReservationStatus.CONFIRMED,
      pickupAt: null,
      pickupOdometerKm: null,
      returnAt: null,
      returnOdometerKm: null,
      createdAt: new Date(),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        ReservationsService,
        { provide: AuthService, useValue: {} },
        ReservationQuoteService,
        { provide: ConfigService, useValue: { getOrThrow: () => 'Europe/Prague' } },
        { provide: AuditService, useValue: { record: async () => undefined } },
        { provide: NestRateLimiter, useValue: new FixedWindowRateLimiter() },
        UserWriteRateLimiter,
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
            transaction: async (cb: (manager: object) => Promise<void>) => cb({}),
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
            save: async (value: typeof reservation) => {
              savedStatus = value.status;
              return value;
            },
          },
        },
      ],
    }).compile();

    const service = moduleRef.get(ReservationsService);
    const result = await service.cancel(reservation.id, reservation.customerUserId);

    assert.equal(savedStatus, ReservationStatus.CANCELLED);
    assert.equal(result.status, ReservationStatus.CANCELLED);
  });

  it('blocks reservation creation while an overdue rental remains open', async () => {
    const manager = {};
    let created = false;
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReservationsService,
        { provide: AuthService, useValue: {} },
        ReservationQuoteService,
        { provide: ConfigService, useValue: { getOrThrow: () => 'Europe/Prague' } },
        { provide: AuditService, useValue: { record: async () => undefined } },
        { provide: NestRateLimiter, useValue: new FixedWindowRateLimiter() },
        UserWriteRateLimiter,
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
            transaction: async (callback: (manager: object) => Promise<unknown>) =>
              callback(manager),
          }),
        },
        {
          provide: VehiclesService,
          useValue: {
            getReservationVehicleForUpdate: async () =>
              Object.assign(new Vehicle(), {
                id: firstVehicle.id,
                dailyRate: 1290,
                currency: 'CZK',
                isActive: true,
                status: VehicleStatus.RENTED,
                branchName: 'Hradec Kralove',
              }),
          },
        },
        {
          provide: ReservationsRepository,
          useValue: {
            hasOverdueOpenRental: async () => true,
            create: async () => {
              created = true;
            },
          },
        },
      ],
    }).compile();
    const startAt = new Date(Date.now() + 2 * 86_400_000);
    await assert.rejects(
      () =>
        moduleRef.get(ReservationsService).create({
          vehicleId: firstVehicle.id,
          customerUserId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          customerName: 'Customer',
          customerEmail: 'customer@example.com',
          startAt,
          endAt: new Date(startAt.getTime() + 86_400_000),
        }),
      ConflictException,
    );
    assert.equal(created, false);
  });
});

describe('AI-approved quote revalidation', () => {
  it('rejects changed pricing before creating the reservation', async () => {
    const startAt = new Date(Date.now() + 2 * 86_400_000);
    let created = false;
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReservationsService,
        { provide: AuthService, useValue: {} },
        ReservationQuoteService,
        { provide: ConfigService, useValue: { getOrThrow: () => 'Europe/Prague' } },
        { provide: AuditService, useValue: { record: async () => undefined } },
        { provide: NestRateLimiter, useValue: new FixedWindowRateLimiter() },
        UserWriteRateLimiter,
        {
          provide: BranchesService,
          useValue: {
            assertActive: async () => undefined,
            assertOpenAt: () => undefined,
            assertReturnAllowedAt: () => undefined,
            getActiveById: async (id: string) => ({ id, name: 'Branch' }),
          },
        },
        { provide: VehicleBlocksRepository, useValue: { hasOverlap: async () => false } },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (run: (manager: object) => Promise<unknown>) => run({}),
          }),
        },
        {
          provide: VehiclesService,
          useValue: {
            getReservationVehicleForUpdate: async () =>
              Object.assign(new Vehicle(), {
                id: firstVehicle.id,
                dailyRate: 1500,
                currency: 'CZK',
                isActive: true,
                status: VehicleStatus.AVAILABLE,
                branchId: firstVehicle.branchId,
                branchName: firstVehicle.branchName,
              }),
          },
        },
        {
          provide: ReservationsRepository,
          useValue: {
            hasOverdueOpenRental: async () => false,
            hasOverlap: async () => false,
            hasBranchConflict: async () => false,
            findPreviousReturnBranch: async () => null,
            create: async () => {
              created = true;
            },
          },
        },
      ],
    }).compile();
    await assert.rejects(
      () =>
        moduleRef.get(ReservationsService).create({
          vehicleId: firstVehicle.id,
          customerUserId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          customerName: 'Customer',
          customerEmail: 'customer@example.com',
          startAt,
          endAt: new Date(startAt.getTime() + 86_400_000),
          quotedTotalPriceCents: 129000,
          quotedCurrency: 'CZK',
        }),
      ConflictException,
    );
    assert.equal(created, false);
  });
});

describe('Customer reservation paging', () => {
  it('passes validated pagination through the service without losing account ownership', async () => {
    let captured: [string, number, number] | undefined;
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReservationsService,
        { provide: AuthService, useValue: {} },
        { provide: ReservationQuoteService, useValue: {} },
        { provide: ConfigService, useValue: { getOrThrow: () => 'Europe/Prague' } },
        { provide: AuditService, useValue: { record: async () => undefined } },
        { provide: NestRateLimiter, useValue: new FixedWindowRateLimiter() },
        UserWriteRateLimiter,
        { provide: VehiclesService, useValue: {} },
        {
          provide: ReservationsRepository,
          useValue: {
            findByCustomerUserId: async (id: string, page: number, limit: number) => {
              captured = [id, page, limit];
              return [];
            },
          },
        },
      ],
    }).compile();
    const result = await moduleRef
      .get(ReservationsService)
      .findByCustomerUserId('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', { page: 3, limit: 25 });
    assert.deepEqual(result, []);
    assert.deepEqual(captured, ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 3, 25]);
  });
});

describe('advisory reservation quote', () => {
  it('uses a consistent read snapshot without acquiring a vehicle write lock', async () => {
    const manager = {};
    const moduleRef = await Test.createTestingModule({
      providers: [
        ReservationQuoteService,
        { provide: ConfigService, useValue: { getOrThrow: () => 'Europe/Prague' } },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (isolation: string, run: (value: object) => Promise<unknown>) => {
              assert.equal(isolation, 'REPEATABLE READ');
              return run(manager);
            },
          }),
        },
        {
          provide: BranchesService,
          useValue: {
            assertActive: async () => undefined,
            assertOpenAt: () => undefined,
            assertReturnAllowedAt: () => undefined,
            getActiveById: async (id: string) => ({ id, name: 'Branch' }),
          },
        },
        { provide: VehicleBlocksRepository, useValue: { hasOverlap: async () => false } },
        {
          provide: VehiclesService,
          useValue: {
            getReservationVehicle: async () => {
              assert.equal(TransactionHost.getInstance().tx, manager);
              return Object.assign(new Vehicle(), firstVehicle, { isActive: true });
            },
            getReservationVehicleForUpdate: async () => {
              throw new Error('Quote must not lock the vehicle');
            },
          },
        },
        {
          provide: ReservationsRepository,
          useValue: {
            hasOverdueOpenRental: async () => false,
            hasOverlap: async () => false,
            hasBranchConflict: async () => false,
            findPreviousReturnBranch: async () => null,
          },
        },
      ],
    }).compile();
    const startAt = new Date(Date.now() + 2 * 86_400_000);
    const quote = await moduleRef.get(ReservationQuoteService).quote({
      vehicleId: firstVehicle.id,
      startAt,
      endAt: new Date(startAt.getTime() + 86_400_000),
    });
    assert.equal(quote.totalPriceCents, 129000);
    assert.equal(quote.currency, 'CZK');
    await moduleRef.close();
  });

  it('allows createForAdmin to book for an administrator account and rejects inactive/unknown accounts', async () => {
    const actorAdminId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const targetAdminId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const createdRecords: {
      customerUserId: string;
      customerName: string;
      customerEmail: string;
    }[] = [];
    const startAt = new Date(Date.now() + 86_400_000);
    const endAt = new Date(startAt.getTime() + 86_400_000);
    const reservationId = '33333333-3333-4333-8333-333333333333';

    const moduleRef = await Test.createTestingModule({
      providers: [
        ReservationsService,
        {
          provide: AuthService,
          useValue: {
            findActiveUser: async (id: string) =>
              id === targetAdminId
                ? {
                    id: targetAdminId,
                    fullName: 'Other Admin',
                    email: 'other-admin@example.com',
                    role: UserRole.ADMIN,
                  }
                : null,
          },
        },
        {
          provide: ReservationQuoteService,
          useValue: {
            prepareQuote: async () => ({
              vehicleId: firstVehicle.id,
              pickupBranchId: firstVehicle.branchId,
              returnBranchId: firstVehicle.branchId,
              pickupBranchName: firstVehicle.branchName,
              returnBranchName: firstVehicle.branchName,
              vehicleSnapshot: { id: firstVehicle.id },
              dailyRate: 1290,
              rentalDays: 1,
              currency: 'CZK',
              totalPrice: 1290,
              totalPriceCents: 129000,
              fingerprint: 'a'.repeat(64),
            }),
          },
        },
        { provide: ConfigService, useValue: { getOrThrow: () => 'Europe/Prague' } },
        { provide: AuditService, useValue: { record: async () => undefined } },
        { provide: NestRateLimiter, useValue: new FixedWindowRateLimiter() },
        UserWriteRateLimiter,
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (run: (manager: object) => Promise<unknown>) => run({}),
          }),
        },
        { provide: VehiclesService, useValue: {} },
        {
          provide: ReservationsRepository,
          useValue: {
            create: async (input: {
              customerUserId: string;
              customerName: string;
              customerEmail: string;
            }) => {
              createdRecords.push(input);
              return { id: reservationId };
            },
            findById: async () => ({
              id: reservationId,
              reservationNumber: 'HRZ-1',
              vehicle: firstVehicle,
              customerUserId: targetAdminId,
              customerName: 'Other Admin',
              customerEmail: 'other-admin@example.com',
              startAt,
              endAt,
              dailyRateSnapshot: 1290,
              rentalDays: 1,
              currency: 'CZK',
              totalPrice: 1290,
              bookedTotalPrice: 1290,
              status: ReservationStatus.CONFIRMED,
              pickupAt: null,
              pickupOdometerKm: null,
              returnAt: null,
              returnOdometerKm: null,
            }),
          },
        },
      ],
    }).compile();

    const service = moduleRef.get(ReservationsService);
    const created = await service.createForAdmin(
      { customerUserId: targetAdminId, vehicleId: firstVehicle.id, startAt, endAt },
      actorAdminId,
    );
    assert.equal(created.id, reservationId);
    assert.equal(createdRecords.length, 1);
    assert.equal(createdRecords[0]?.customerUserId, targetAdminId);
    assert.equal(createdRecords[0]?.customerEmail, 'other-admin@example.com');

    await assert.rejects(
      () =>
        service.createForAdmin(
          {
            customerUserId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
            vehicleId: firstVehicle.id,
            startAt,
            endAt,
          },
          actorAdminId,
        ),
      NotFoundException,
    );
    await moduleRef.close();
  });
});

describe('shared reservation mutation budget', () => {
  it('counts failed creations and applies the same limit to cancellation and changes before database work', async () => {
    const module = await Test.createTestingModule({
      providers: [
        ReservationsService,
        { provide: AuthService, useValue: {} },
        ReservationQuoteService,
        ReservationChangeService,
        { provide: ConfigService, useValue: { getOrThrow: () => 'Europe/Prague' } },
        { provide: AuditService, useValue: { record: async () => undefined } },
        { provide: NestRateLimiter, useValue: new FixedWindowRateLimiter() },
        UserWriteRateLimiter,
        ...[BranchesService, VehicleBlocksRepository, VehiclesService, ReservationsRepository].map(
          (provide) => ({ provide, useValue: {} }),
        ),
      ],
    }).compile();
    const service = module.get(ReservationsService);
    const changeService = module.get(ReservationChangeService);
    const customerUserId = 'customer';
    for (let count = 0; count < 30; count += 1) {
      await assert.rejects(
        () =>
          service.create({
            vehicleId: 'vehicle',
            customerUserId,
            customerName: 'Customer',
            customerEmail: 'c@example.com',
            startAt: new Date(),
            endAt: new Date(),
            idempotencyKey: 'invalid key',
          }),
        BadRequestException,
      );
    }
    await assert.rejects(() => service.cancel('booking', customerUserId), WriteRateLimitException);
    await assert.rejects(
      () =>
        changeService.changeForCustomer(customerUserId, {
          reservationId: 'booking',
          startAt: new Date(),
          endAt: new Date(),
          quoteFingerprint: '',
          quotedTotalPriceCents: 0,
          quotedCurrency: 'CZK',
        }),
      WriteRateLimitException,
    );
    await module.close();
  });
});
