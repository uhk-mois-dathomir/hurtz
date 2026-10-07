import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';

import { FuelType, VehicleCategory, VehicleStatus, Transmission } from '../vehicles/entities/vehicle.entity';
import { VehiclesService } from '../vehicles/vehicles.service';
import { ReservationsRepository } from './reservations.repository';
import { ReservationsService } from './reservations.service';

const firstVehicle = {
  id: '11111111-1111-4111-8111-111111111111',
  make: 'Skoda',
  model: 'Octavia',
  category: VehicleCategory.COMPACT,
  transmission: Transmission.AUTOMATIC,
  fuelType: FuelType.DIESEL,
  seats: 5,
  dailyRate: 1290,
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
      startAt: new Date('2026-10-10T08:00:00Z'),
      endAt: new Date('2026-10-12T08:00:00Z'),
    });

    assert.deepEqual(requestedVehicleIds, [firstVehicle.id, secondVehicle.id]);
    assert.deepEqual(result.map((vehicle) => vehicle.id), [firstVehicle.id]);
  });
});
