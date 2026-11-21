import { TransactionHost } from '@nestjs-cls/transactional';
import { createTestTransactionHost } from '../../../common/testing/transaction-host';
import { NestRateLimiter } from '../../../common/security/nestjs-rate-limiter';
import { FixedWindowRateLimiter } from '../../../common/security/rate-limit-test-helper';
import { UserWriteRateLimiter } from '../../../common/security/user-write-rate-limiter';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DataSource, EntityManager } from 'typeorm';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { BranchesService } from '../../branches/services/branches.service';
import { CustomersService } from '../../customers/services/customers.service';
import { PublicVehicleResponseDto } from '../../vehicles/dto/public-vehicle-response.dto';
import { Vehicle, VehicleStatus } from '../../vehicles/entities/vehicle.entity';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { Reservation, ReservationStatus } from '../entities/reservation.entity';
import { ReservationsRepository } from '../repositories/reservations.repository';
import { VehicleBlocksRepository } from '../repositories/vehicle-blocks.repository';
import { RentalLifecycleService } from '../services/rental-lifecycle.service';
import { ReservationChangeService } from '../services/reservation-change.service';
import { ReservationQuoteService } from '../services/reservation-quote.service';
import { ReservationsService } from '../services/reservations.service';
import { VehicleBlocksService } from '../services/vehicle-blocks.service';

const day = 86_400_000;
async function fixture(
  options: { overlap?: boolean; maintenance?: boolean; branchConflict?: boolean } = {},
) {
  const now = Date.now();
  const vehicle = Object.assign(new Vehicle(), {
    id: '22222222-2222-4222-8222-222222222222',
    branchId: 'branch',
    branchName: 'Branch',
    isActive: true,
    status: VehicleStatus.AVAILABLE,
    dailyRate: 9999,
  });
  const reservation: Reservation = Object.assign(new Reservation(), {
    id: '33333333-3333-4333-8333-333333333333',
    customerUserId: 'customer',
    vehicleId: vehicle.id,
    vehicle,
    vehicleSnapshot: PublicVehicleResponseDto.fromEntity(vehicle),
    status: ReservationStatus.CONFIRMED,
    startAt: new Date(now + day),
    endAt: new Date(now + 2 * day),
    pickupAt: null,
    returnAt: null,
    dailyRateSnapshot: 1000,
    totalPrice: 1000,
    rentalDays: 1,
    currency: 'CZK',
    pickupBranchId: 'branch',
    returnBranchId: 'branch',
    pickupBranchNameSnapshot: 'Branch',
    returnBranchNameSnapshot: 'Branch',
  });
  const manager = new EntityManager(new DataSource({ type: 'postgres' }));
  let writes = 0;
  let audits = 0;
  const module = await Test.createTestingModule({
    providers: [
      ReservationsService,
      ReservationQuoteService,
      ReservationChangeService,
      RentalLifecycleService,
      VehicleBlocksService,
      { provide: ConfigService, useValue: { getOrThrow: () => 'Europe/Prague' } },
      { provide: NestRateLimiter, useValue: new FixedWindowRateLimiter() },
      UserWriteRateLimiter,
      {
        provide: TransactionHost,
        useValue: createTestTransactionHost({
          transaction: (run: (value: EntityManager) => Promise<unknown>) => run(manager),
        }),
      },
      { provide: CustomersService, useValue: {} },
      {
        provide: VehiclesService,
        useValue: { getReservationVehicleForUpdate: async () => vehicle },
      },
      {
        provide: BranchesService,
        useValue: {
          getActiveById: async () => ({ id: 'branch' }),
          assertOpenAt: () => undefined,
          assertReturnAllowedAt: () => undefined,
        },
      },
      {
        provide: VehicleBlocksRepository,
        useValue: { hasOverlap: async () => options.maintenance ?? false },
      },
      {
        provide: ReservationsRepository,
        useValue: {
          findByIdForUpdate: async () => reservation,
          findById: async () => reservation,
          findPreviousReturnBranch: async () => null,
          hasFollowingBranchConflict: async () => false,
          hasBranchConflict: async () => options.branchConflict ?? false,
          hasOverdueOpenRental: async () => false,
          hasOverlap: async (_id: string, _start: Date, _end: Date, excluded: string) => {
            assert.equal(excluded, reservation.id);
            return options.overlap ?? false;
          },
          save: async () => {
            writes++;
          },
        },
      },
      {
        provide: AuditService,
        useValue: {
          record: async (event: { source: AuditSource }) => {
            assert.equal(event.source, AuditSource.MCP);
            assert.equal(TransactionHost.getInstance().tx, manager);
            audits++;
          },
        },
      },
    ],
  }).compile();
  return {
    service: module.get(ReservationChangeService),
    reservation,
    input: {
      reservationId: reservation.id,
      startAt: reservation.startAt,
      endAt: new Date(now + 3 * day),
    },
    counts: () => ({ writes, audits }),
  };
}

describe('customer reservation changes', () => {
  it('quotes without writing, preserves agreed daily rate, then audits the accepted change', async () => {
    const { service, input, counts } = await fixture();
    const quote = await service.quoteChangeForCustomer('customer', input);
    assert.deepEqual(counts(), { writes: 0, audits: 0 });
    assert.equal(quote.dailyRate, 1000);
    assert.equal(quote.priceDifference, quote.totalPrice - 1000);
    const result = await service.changeForCustomer(
      'customer',
      {
        ...input,
        quoteFingerprint: quote.fingerprint,
        quotedTotalPriceCents: quote.totalPriceCents,
        quotedCurrency: quote.currency,
      },
      AuditSource.MCP,
    );
    assert.equal(result.endAt, input.endAt);
    assert.deepEqual(counts(), { writes: 1, audits: 1 });
  });

  it('rejects another customer before preparing or changing their reservation', async () => {
    const { service, input, counts } = await fixture();
    await assert.rejects(service.quoteChangeForCustomer('foreign', input), NotFoundException);
    await assert.rejects(
      service.changeForCustomer('foreign', {
        ...input,
        quoteFingerprint: 'a'.repeat(64),
        quotedTotalPriceCents: 100,
        quotedCurrency: 'CZK',
      }),
      NotFoundException,
    );
    assert.deepEqual(counts(), { writes: 0, audits: 0 });
  });

  for (const options of [{ overlap: true }, { maintenance: true }, { branchConflict: true }]) {
    it(`rejects unavailable dates: ${JSON.stringify(options)}`, async () => {
      const { service, input, counts } = await fixture(options);
      await assert.rejects(service.quoteChangeForCustomer('customer', input), ConflictException);
      assert.deepEqual(counts(), { writes: 0, audits: 0 });
    });
  }

  it('rejects changed consent and stale reservation state without any writes', async () => {
    const { service, reservation, input, counts } = await fixture();
    const quote = await service.quoteChangeForCustomer('customer', input);
    const accepted = {
      ...input,
      quoteFingerprint: quote.fingerprint,
      quotedTotalPriceCents: quote.totalPriceCents,
      quotedCurrency: quote.currency,
    };
    await assert.rejects(
      service.changeForCustomer('customer', { ...accepted, quotedCurrency: 'EUR' }),
      ConflictException,
    );
    reservation.endAt = new Date(reservation.endAt.getTime() + 60_000);
    await assert.rejects(service.changeForCustomer('customer', accepted), ConflictException);
    assert.deepEqual(counts(), { writes: 0, audits: 0 });
  });

  it('allows a current rental to extend, but never move the start or shorten its end', async () => {
    const { service, reservation, input } = await fixture();
    reservation.startAt = new Date(Date.now() - day);
    reservation.pickupAt = reservation.startAt;
    const extension = { ...input, startAt: reservation.startAt };
    assert.equal((await service.quoteChangeForCustomer('customer', extension)).endAt, input.endAt);
    await assert.rejects(
      service.quoteChangeForCustomer('customer', {
        ...extension,
        startAt: new Date(reservation.startAt.getTime() + 1000),
      }),
      ConflictException,
    );
    await assert.rejects(
      service.quoteChangeForCustomer('customer', {
        ...extension,
        endAt: new Date(reservation.endAt.getTime() - 1000),
      }),
      ConflictException,
    );
    reservation.endAt = new Date(Date.now() - 1000);
    await assert.rejects(service.quoteChangeForCustomer('customer', extension), ConflictException);
  });

  it('rejects completed, cancelled, no-show, already-started and unchanged bookings', async () => {
    const { service, reservation, input } = await fixture();
    for (const status of [
      ReservationStatus.COMPLETED,
      ReservationStatus.CANCELLED,
      ReservationStatus.NO_SHOW,
    ]) {
      reservation.status = status;
      await assert.rejects(service.quoteChangeForCustomer('customer', input), ConflictException);
    }
    reservation.status = ReservationStatus.CONFIRMED;
    await assert.rejects(
      service.quoteChangeForCustomer('customer', {
        ...input,
        endAt: reservation.endAt,
      }),
      BadRequestException,
    );
    reservation.startAt = new Date(Date.now() - 1000);
    await assert.rejects(service.quoteChangeForCustomer('customer', input), ConflictException);
  });
});
