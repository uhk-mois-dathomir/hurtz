import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';

import { VehicleStatus } from '../entities/vehicle.entity';
import { VehicleEventsRepository } from '../repositories/vehicle-events.repository';
import { VehiclesRepository } from '../repositories/vehicles.repository';
import { VehiclesService } from '../services/vehicles.service';

describe('VehiclesService fleet status rules', () => {
  it('does not allow fleet editing to set RENTED directly', async () => {
    const vehicle = {
      id: '11111111-1111-4111-8111-111111111111',
      status: VehicleStatus.AVAILABLE,
      odometerKm: 10_000,
      isActive: true,
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        VehiclesService,
        { provide: DataSource, useValue: {} },
        {
          provide: VehiclesRepository,
          useValue: {
            findById: async () => vehicle,
          },
        },
        {
          provide: VehicleEventsRepository,
          useValue: {},
        },
      ],
    }).compile();

    const service = moduleRef.get(VehiclesService);

    await assert.rejects(
      () =>
        service.updateFleetVehicle(vehicle.id, {
          status: VehicleStatus.RENTED,
        }),
      ConflictException,
    );
  });

  it('does not allow fleet editing to release a RENTED vehicle', async () => {
    const vehicle = {
      id: '22222222-2222-4222-8222-222222222222',
      status: VehicleStatus.RENTED,
      odometerKm: 10_000,
      isActive: true,
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        VehiclesService,
        {
          provide: VehiclesRepository,
          useValue: {
            findById: async () => vehicle,
          },
        },
        {
          provide: VehicleEventsRepository,
          useValue: {},
        },
      ],
    }).compile();

    const service = moduleRef.get(VehiclesService);

    await assert.rejects(
      () =>
        service.updateFleetVehicle(vehicle.id, {
          status: VehicleStatus.AVAILABLE,
        }),
      ConflictException,
    );
  });
});
