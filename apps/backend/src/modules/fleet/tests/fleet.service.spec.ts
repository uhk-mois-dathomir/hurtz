import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';

import { BranchesService } from '../../branches/services/branches.service';
import { ReservationsService } from '../../reservations/services/reservations.service';
import { VehicleStatus } from '../../vehicles/entities/vehicle.entity';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { FleetService } from '../services/fleet.service';

describe('FleetService', () => {
  it('checks future reservations under the vehicle row lock before maintenance', async () => {
    const steps: string[] = [];
    const manager = {};
    const moduleRef = await Test.createTestingModule({
      providers: [
        FleetService,
        {
          provide: DataSource,
          useValue: {
            transaction: async (callback: (manager: object) => Promise<unknown>) => {
              steps.push('begin');
              const result: unknown = await callback(manager);
              steps.push('commit');
              return result;
            },
          },
        },
        {
          provide: VehiclesService,
          useValue: {
            getReservationVehicleForUpdate: async () => { steps.push('lock'); return { id: 'vehicle' }; },
            updateFleetVehicle: async () => { steps.push('update'); },
          },
        },
        {
          provide: ReservationsService,
          useValue: {
            hasFutureConfirmedReservation: async (_id: string, receivedManager: object) => {
              assert.equal(receivedManager, manager);
              steps.push('check');
              return true;
            },
          },
        },
        { provide: BranchesService, useValue: { assertActive: async () => undefined } },
      ],
    }).compile();

    const service = moduleRef.get(FleetService);
    await assert.rejects(
      () => service.update('11111111-1111-4111-8111-111111111111', {
        status: VehicleStatus.MAINTENANCE,
      }),
      ConflictException,
    );
    assert.deepEqual(steps, ['begin', 'lock', 'check']);
  });
});
