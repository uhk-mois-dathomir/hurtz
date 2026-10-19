import assert from 'node:assert/strict';
import { after, afterEach, before, describe, it } from 'node:test';
import { QueryFailedError } from 'typeorm';

import { Branch } from '../../modules/branches/entities/branch.entity';
import {
  Reservation,
  ReservationStatus,
} from '../../modules/reservations/entities/reservation.entity';
import { VehicleBlock } from '../../modules/reservations/entities/vehicle-block.entity';
import { PublicVehicleResponseDto } from '../../modules/vehicles/dto/public-vehicle-response.dto';
import {
  FuelType,
  Transmission,
  Vehicle,
  VehicleCategory,
  VehicleStatus,
} from '../../modules/vehicles/entities/vehicle.entity';
import dataSource from '../data-source';
import { assertSafeE2eDatabase } from './test-database.guard';

function hasDatabaseErrorCode(error: unknown, code: string): boolean {
  if (!(error instanceof QueryFailedError)) {
    return false;
  }
  const driverError: unknown = error.driverError;
  return (
    typeof driverError === 'object' &&
    driverError !== null &&
    'code' in driverError &&
    driverError.code === code
  );
}

async function createIntegrityFixture(): Promise<{ vehicle: Vehicle; reservation: Reservation }> {
  const branches = dataSource.getRepository(Branch);
  await branches.save(
    branches.create({ name: 'Integrity branch', isActive: true, latitude: null, longitude: null }),
  );
  const vehicles = dataSource.getRepository(Vehicle);
  const vehicle = await vehicles.save(
    vehicles.create({
      make: 'Skoda',
      model: 'Scala',
      registrationPlate: 'INTEGRITY-1',
      vin: 'TMBJG7NE7L0123457',
      category: VehicleCategory.COMPACT,
      transmission: Transmission.MANUAL,
      fuelType: FuelType.PETROL,
      seats: 5,
      dailyRate: 1000,
      currency: 'CZK',
      status: VehicleStatus.AVAILABLE,
      isActive: true,
      odometerKm: 100,
      branchName: 'Integrity branch',
      latitude: null,
      longitude: null,
    }),
  );
  const reservations = dataSource.getRepository(Reservation);
  const reservation = await reservations.save(
    reservations.create({
      vehicleId: vehicle.id,
      vehicleSnapshot: PublicVehicleResponseDto.fromEntity(vehicle),
      customerUserId: null,
      customerName: 'Test Customer',
      customerEmail: 'integrity@example.com',
      startAt: new Date('2026-11-01T09:00:00Z'),
      endAt: new Date('2026-11-02T09:00:00Z'),
      dailyRateSnapshot: 1000,
      rentalDays: 1,
      currency: 'CZK',
      totalPrice: 1000,
      status: ReservationStatus.CONFIRMED,
      pickupAt: null,
      pickupOdometerKm: null,
      returnAt: null,
      returnOdometerKm: null,
    }),
  );
  return { vehicle, reservation };
}

describe('reservation overlap database constraint', () => {
  before(async () => {
    assertSafeE2eDatabase();
    if (!dataSource.isInitialized) {
      await dataSource.initialize();
    }
    await dataSource.runMigrations();
  });

  afterEach(async () => {
    if (!dataSource.isInitialized) return;
    assertSafeE2eDatabase();
    await dataSource.query(
      'TRUNCATE TABLE rate_limit_windows, reservations, vehicle_events, vehicles, branches RESTART IDENTITY CASCADE',
    );
  });

  after(async () => {
    if (dataSource.isInitialized) {
      await dataSource.destroy();
    }
  });

  it('rejects overlapping confirmed reservations but ignores cancelled reservations', async () => {
    const branchRepository = dataSource.getRepository(Branch);
    const vehicleRepository = dataSource.getRepository(Vehicle);
    const reservationRepository = dataSource.getRepository(Reservation);

    await branchRepository.save(
      branchRepository.create({
        name: 'Test branch',
        address: null,
        latitude: null,
        longitude: null,
        isActive: true,
      }),
    );

    const vehicle = await vehicleRepository.save(
      vehicleRepository.create({
        make: 'Constraint',
        model: 'Test',
        registrationPlate: 'OVERLAP-1',
        vin: 'TMBJG7NE7L0123456',
        category: VehicleCategory.COMPACT,
        transmission: Transmission.AUTOMATIC,
        fuelType: FuelType.PETROL,
        seats: 5,
        dailyRate: 1000,
        currency: 'CZK',
        status: VehicleStatus.AVAILABLE,
        isActive: true,
        odometerKm: 100,
        branchName: 'Test branch',
        latitude: null,
        longitude: null,
      }),
    );

    const vehicleSnapshot = PublicVehicleResponseDto.fromEntity(vehicle);
    const startAt = new Date('2026-11-01T09:00:00Z');
    const endAt = new Date('2026-11-03T09:00:00Z');

    await reservationRepository.save(
      reservationRepository.create({
        vehicleId: vehicle.id,
        vehicleSnapshot,
        customerUserId: null,
        customerName: 'First Customer',
        customerEmail: 'first@example.com',
        startAt,
        endAt,
        dailyRateSnapshot: 1000,
        rentalDays: 2,
        currency: 'CZK',
        totalPrice: 2000,
        status: ReservationStatus.CONFIRMED,
        pickupAt: null,
        pickupOdometerKm: null,
        returnAt: null,
        returnOdometerKm: null,
      }),
    );

    await assert.rejects(
      reservationRepository.save(
        reservationRepository.create({
          vehicleId: vehicle.id,
          vehicleSnapshot,
          customerUserId: null,
          customerName: 'Second Customer',
          customerEmail: 'second@example.com',
          startAt: new Date('2026-11-02T09:00:00Z'),
          endAt: new Date('2026-11-04T09:00:00Z'),
          dailyRateSnapshot: 1000,
          rentalDays: 2,
          currency: 'CZK',
          totalPrice: 2000,
          status: ReservationStatus.CONFIRMED,
          pickupAt: null,
          pickupOdometerKm: null,
          returnAt: null,
          returnOdometerKm: null,
        }),
      ),
      (error: unknown) => hasDatabaseErrorCode(error, '23P01'),
    );

    const cancelled = await reservationRepository.save(
      reservationRepository.create({
        vehicleId: vehicle.id,
        vehicleSnapshot,
        customerUserId: null,
        customerName: 'Cancelled Customer',
        customerEmail: 'cancelled@example.com',
        startAt: new Date('2026-11-02T09:00:00Z'),
        endAt: new Date('2026-11-04T09:00:00Z'),
        dailyRateSnapshot: 1000,
        rentalDays: 2,
        currency: 'CZK',
        totalPrice: 2000,
        status: ReservationStatus.CANCELLED,
        pickupAt: null,
        pickupOdometerKm: null,
        returnAt: null,
        returnOdometerKm: null,
      }),
    );

    assert.equal(cancelled.status, ReservationStatus.CANCELLED);
  });

  it('prevents overlapping maintenance blocks while allowing adjacent intervals', async () => {
    const branchRepo = dataSource.getRepository(Branch);
    const vehicleRepo = dataSource.getRepository(Vehicle);
    const blockRepo = dataSource.getRepository(VehicleBlock);

    await branchRepo.save(
      branchRepo.create({
        name: 'Maintenance branch',
        address: null,
        latitude: null,
        longitude: null,
        isActive: true,
      }),
    );
    const vehicle = await vehicleRepo.save(
      vehicleRepo.create({
        make: 'Skoda',
        model: 'Scala',
        registrationPlate: 'BLOCK-TEST-1',
        vin: 'TMBJG7NE7L0123457',
        category: VehicleCategory.COMPACT,
        transmission: Transmission.MANUAL,
        fuelType: FuelType.PETROL,
        seats: 5,
        dailyRate: 900,
        currency: 'CZK',
        status: VehicleStatus.AVAILABLE,
        isActive: true,
        odometerKm: 0,
        branchName: 'Maintenance branch',
        latitude: null,
        longitude: null,
      }),
    );

    const createBlock = (start: string, end: string) =>
      blockRepo.create({
        vehicleId: vehicle.id,
        startAt: new Date(start),
        endAt: new Date(end),
        reason: 'Scheduled inspection',
      });

    await blockRepo.save(createBlock('2026-12-01T09:00:00Z', '2026-12-02T09:00:00Z'));
    await assert.rejects(
      blockRepo.save(createBlock('2026-12-02T08:00:00Z', '2026-12-03T09:00:00Z')),
      (error: unknown) => hasDatabaseErrorCode(error, '23P01'),
    );
    const adjacent = await blockRepo.save(
      createBlock('2026-12-02T09:00:00Z', '2026-12-03T09:00:00Z'),
    );
    assert.ok(adjacent.id);
  });
  it('rejects invalid lifecycle, handover and GPS data even through direct SQL', async () => {
    const { vehicle, reservation } = await createIntegrityFixture();
    await assert.rejects(
      dataSource.query(`UPDATE reservations SET status = 'COMPLETED' WHERE id = $1`, [
        reservation.id,
      ]),
      (error) => hasDatabaseErrorCode(error, '23514'),
    );
    await assert.rejects(
      dataSource.query(`UPDATE reservations SET "pickupFuelPercent" = 101 WHERE id = $1`, [
        reservation.id,
      ]),
      (error) => hasDatabaseErrorCode(error, '23514'),
    );
    await assert.rejects(
      dataSource.query(`UPDATE reservations SET "pickupConditionNotes" = 'Damage' WHERE id = $1`, [
        reservation.id,
      ]),
      (error) => hasDatabaseErrorCode(error, '23514'),
    );
    await assert.rejects(
      dataSource.query(`UPDATE vehicles SET latitude = 91, longitude = 15 WHERE id = $1`, [
        vehicle.id,
      ]),
      (error) => hasDatabaseErrorCode(error, '23514'),
    );
    await assert.rejects(
      dataSource.query(`UPDATE branches SET longitude = 15 WHERE name = 'Integrity branch'`),
      (error) => hasDatabaseErrorCode(error, '23514'),
    );
  });

  it('serializes concurrent reservation and maintenance writes in both directions', async () => {
    const { vehicle, reservation } = await createIntegrityFixture();
    await dataSource.getRepository(Reservation).delete(reservation.id);
    const booking = { ...reservation };
    for (const reverse of [false, true]) {
      const first = dataSource.createQueryRunner();
      const second = dataSource.createQueryRunner();
      await first.connect();
      await second.connect();
      await first.startTransaction();
      await second.startTransaction();
      const block = {
        vehicleId: vehicle.id,
        startAt: booking.startAt,
        endAt: booking.endAt,
        reason: 'Inspection',
      };
      try {
        if (reverse) await first.manager.getRepository(VehicleBlock).save(block);
        else await first.manager.getRepository(Reservation).save(booking);
        const waiting = reverse
          ? second.manager.getRepository(Reservation).save(booking)
          : second.manager.getRepository(VehicleBlock).save(block);
        // Attach a rejection handler immediately; the second writer must wait for the first commit.
        const rejected = assert.rejects(waiting, (error) => hasDatabaseErrorCode(error, '23P01'));
        await first.commitTransaction();
        await rejected;
        await second.rollbackTransaction();
      } finally {
        if (first.isTransactionActive) await first.rollbackTransaction();
        if (second.isTransactionActive) await second.rollbackTransaction();
        await first.release();
        await second.release();
      }
      await dataSource.getRepository(Reservation).delete({ vehicleId: vehicle.id });
      await dataSource.getRepository(VehicleBlock).delete({ vehicleId: vehicle.id });
    }
  });

  it('rejects a one-way reservation that would strand a later booking at another branch', async () => {
    const { vehicle, reservation } = await createIntegrityFixture();
    const branches = dataSource.getRepository(Branch);
    const destination = await branches.save(
      branches.create({ name: 'Other branch', isActive: true }),
    );
    const bookings = dataSource.getRepository(Reservation);
    await assert.rejects(
      bookings.save(
        bookings.create({
          ...reservation,
          id: undefined,
          startAt: new Date('2026-10-31T09:00:00Z'),
          endAt: reservation.startAt,
          returnBranchId: destination.id,
          returnBranchNameSnapshot: destination.name,
        }),
      ),
      (error) => hasDatabaseErrorCode(error, '23P01'),
    );
    const sameBranch = await bookings.save(
      bookings.create({
        ...reservation,
        id: undefined,
        startAt: reservation.endAt,
        endAt: new Date('2026-11-03T09:00:00Z'),
        vehicleId: vehicle.id,
      }),
    );
    assert.ok(sameBranch.id);
  });
  it('keeps migration generation aligned with entities without dropping database protections', async () => {
    const diff = await dataSource.driver.createSchemaBuilder().log();
    assert.deepEqual(
      diff.upQueries.map((query) => query.query),
      [],
    );
  });
});
