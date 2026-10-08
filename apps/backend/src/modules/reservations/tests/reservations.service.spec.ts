import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';

import { FuelType, VehicleCategory, VehicleStatus, Transmission } from '../../vehicles/entities/vehicle.entity';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { ReservationStatus } from '../entities/reservation.entity';
import { ReservationsRepository } from '../repositories/reservations.repository';
import { ReservationsService } from '../services/reservations.service';

const firstVehicle = {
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

const secondVehicle = {
  ...firstVehicle,
  id: '22222222-2222-4222-8222-222222222222',
  model: 'Fabia',
  dailyRate: 890,
};

describe('ReservationsService', () => {
  it('removes vehicles with an overlapping reservation from availability', async () => {
    let requestedVehicleIds: readonly string[] = [];

    const moduleRef = await Test.createTestingModule({
      providers: [
        ReservationsService,
        { provide: DataSource, useValue: {} },
        {
          provide: VehiclesService,
          useValue: {
            search: async () => [firstVehicle, secondVehicle],
          },
        },
        {
          provide: ReservationsRepository,
          useValue: {
            findOverlappingVehicleIds: async (vehicleIds: readonly string[]) => {
              requestedVehicleIds = vehicleIds;
              return new Set([secondVehicle.id]);
            },
          },
        },
      ],
    }).compile();

    const service = moduleRef.get(ReservationsService);
    const result = await service.findAvailableVehicles({
      page: 1,
      limit: 20,
      startAt: new Date('2026-10-10T08:00:00Z'),
      endAt: new Date('2026-10-12T08:00:00Z'),
    });

    assert.deepEqual(requestedVehicleIds, [firstVehicle.id, secondVehicle.id]);
    assert.deepEqual(result.map((vehicle) => vehicle.id), [firstVehicle.id]);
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
        { provide: DataSource, useValue: { transaction: async (cb: (manager: object) => Promise<void>) => cb({}) } },
        { provide: VehiclesService, useValue: {} },
        {
          provide: ReservationsRepository,
          useValue: {
            findByIdForUpdate: async () => reservation,
            findById: async () => reservation,
            saveWithManager: async (_manager: object, value: typeof reservation) => {
              savedStatus = value.status;
              return value;
            },
          },
        },
      ],
    }).compile();

    const service = moduleRef.get(ReservationsService);
    const result = await service.cancel(
      reservation.id,
      reservation.customerUserId,
    );

    assert.equal(savedStatus, ReservationStatus.CANCELLED);
    assert.equal(result.status, ReservationStatus.CANCELLED);
  });
});
