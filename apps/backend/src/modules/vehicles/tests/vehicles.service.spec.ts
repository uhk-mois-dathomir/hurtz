import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';

import { VehicleStatus } from '../entities/vehicle.entity';
import { VehicleEventsRepository } from '../repositories/vehicle-events.repository';
import { VehiclesRepository } from '../repositories/vehicles.repository';
import { VehiclesService } from '../services/vehicles.service';

describe('VehiclesService fleet status rules', () => {
  for (const status of [VehicleStatus.AVAILABLE, VehicleStatus.RENTED]) {
    it(`rejects fleet transitions involving RENTED from ${status}`, async () => {
      const vehicle = {
        id: '11111111-1111-4111-8111-111111111111',
        status,
        odometerKm: 10_000,
        isActive: true,
      };

      const moduleRef = await Test.createTestingModule({
        providers: [
          VehiclesService,
          { provide: DataSource, useValue: { transaction: async (action: (manager: object) => Promise<unknown>) => action({}) } },
          {
            provide: VehiclesRepository,
            useValue: { findByIdForUpdate: async () => vehicle },
          },
          { provide: VehicleEventsRepository, useValue: {} },
        ],
      }).compile();

      const service = moduleRef.get(VehiclesService);
      await assert.rejects(
        () => service.updateFleetVehicle(vehicle.id, {
          status: status === VehicleStatus.AVAILABLE ? VehicleStatus.RENTED : VehicleStatus.AVAILABLE,
        }),
        ConflictException,
      );
    });
  }

  it('does not expose inactive vehicles in public detail', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        VehiclesService,
        { provide: DataSource, useValue: {} },
        { provide: VehiclesRepository, useValue: { findById: async () => ({ isActive: false }) } },
        { provide: VehicleEventsRepository, useValue: {} },
      ],
    }).compile();
    await assert.rejects(
      () => moduleRef.get(VehiclesService).getById('11111111-1111-4111-8111-111111111111'),
      NotFoundException,
    );
  });
});
