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
      'TRUNCATE TABLE reservations, vehicle_events, vehicles, branches RESTART IDENTITY CASCADE',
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

    await branchRepo.save(branchRepo.create({
      name: 'Maintenance branch',
      address: null,
      latitude: null,
      longitude: null,
      isActive: true,
    }));
    const vehicle = await vehicleRepo.save(vehicleRepo.create({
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
    }));

    const createBlock = (start: string, end: string) => blockRepo.create({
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
});
