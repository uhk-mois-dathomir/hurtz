import assert from 'node:assert/strict';
import { after, afterEach, before, describe, it } from 'node:test';
import { QueryFailedError } from 'typeorm';

import { Reservation, ReservationStatus } from '../../modules/reservations/entities/reservation.entity';
import {
  FuelType,
  Transmission,
  Vehicle,
  VehicleCategory,
  VehicleStatus,
} from '../../modules/vehicles/entities/vehicle.entity';
import dataSource from '../data-source';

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
    if (!dataSource.isInitialized) {
      await dataSource.initialize();
    }
  });

  afterEach(async () => {
    await dataSource
      .getRepository(Reservation)
      .createQueryBuilder()
      .delete()
      .execute();
    await dataSource
      .getRepository(Vehicle)
      .createQueryBuilder()
      .delete()
      .execute();
  });

  after(async () => {
    if (dataSource.isInitialized) {
      await dataSource.destroy();
    }
  });

  it('rejects overlapping confirmed reservations but ignores cancelled reservations', async () => {
    const vehicleRepository = dataSource.getRepository(Vehicle);
    const reservationRepository = dataSource.getRepository(Reservation);

    const vehicle = await vehicleRepository.save(
      vehicleRepository.create({
        make: 'Constraint',
        model: 'Test',
        category: VehicleCategory.COMPACT,
        transmission: Transmission.AUTOMATIC,
        fuelType: FuelType.PETROL,
        seats: 5,
        dailyRate: 1000,
        status: VehicleStatus.AVAILABLE,
        isActive: true,
        odometerKm: 100,
        branchName: 'Test branch',
        latitude: null,
        longitude: null,
      }),
    );

    const startAt = new Date('2026-11-01T09:00:00Z');
    const endAt = new Date('2026-11-03T09:00:00Z');

    await reservationRepository.save(
      reservationRepository.create({
        vehicleId: vehicle.id,
        customerName: 'First Customer',
        customerEmail: 'first@example.com',
        startAt,
        endAt,
        totalPrice: 2000,
        status: ReservationStatus.CONFIRMED,
      }),
    );

    await assert.rejects(
      reservationRepository.save(
        reservationRepository.create({
          vehicleId: vehicle.id,
          customerName: 'Second Customer',
          customerEmail: 'second@example.com',
          startAt: new Date('2026-11-02T09:00:00Z'),
          endAt: new Date('2026-11-04T09:00:00Z'),
          totalPrice: 2000,
          status: ReservationStatus.CONFIRMED,
        }),
      ),
      (error: unknown) => hasDatabaseErrorCode(error, '23P01'),
    );

    const cancelled = await reservationRepository.save(
      reservationRepository.create({
        vehicleId: vehicle.id,
        customerName: 'Cancelled Customer',
        customerEmail: 'cancelled@example.com',
        startAt: new Date('2026-11-02T09:00:00Z'),
        endAt: new Date('2026-11-04T09:00:00Z'),
        totalPrice: 2000,
        status: ReservationStatus.CANCELLED,
      }),
    );

    assert.equal(cancelled.status, ReservationStatus.CANCELLED);
  });
});
