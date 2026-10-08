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

  it('rejects branch moves with upcoming reservations and odometer changes while rented', async () => {
    const manager = {};
    const calls: string[] = [];
    const vehicle = { id: '11111111-1111-4111-8111-111111111111', status: VehicleStatus.AVAILABLE, branchName: 'Original' };
    const moduleRef = await Test.createTestingModule({
      providers: [
        FleetService,
        { provide: DataSource, useValue: {
          transaction: async (action: (manager: object) => Promise<unknown>) => action(manager),
        } },
        { provide: VehiclesService, useValue: {
          getReservationVehicleForUpdate: async () => vehicle,
          updateFleetVehicle: async () => { calls.push('update'); },
        } },
        { provide: BranchesService, useValue: {
          assertActive: async () => { calls.push('branch'); },
        } },
        { provide: ReservationsService, useValue: {
          hasFutureConfirmedReservation: async () => true,
        } },
      ],
    }).compile();
    const service = moduleRef.get(FleetService);
    await assert.rejects(() => service.update(vehicle.id, { branchName: 'Other' }), ConflictException);
    assert.deepEqual(calls, ['branch']);
    vehicle.status = VehicleStatus.RENTED;
    await assert.rejects(() => service.update(vehicle.id, { odometerKm: 12000 }), ConflictException);
    assert.deepEqual(calls, ['branch']);
  });
});

describe('FleetService identity integrity', () => {
  it('prevents changing VIN or registration plate while a future booking exists', async () => {
    const manager = {};
    const vehicle = {
      id: '11111111-1111-4111-8111-111111111111',
      status: VehicleStatus.AVAILABLE,
      branchName: 'Hradec Kralove',
      registrationPlate: '1H10001',
      vin: 'TMBJG7NE7L0123456',
    };
    let written = false;
    const moduleRef = await Test.createTestingModule({
      providers: [
        FleetService,
        { provide: DataSource, useValue: {
          transaction: async (fn: (manager: object) => Promise<unknown>) => fn(manager),
        } },
        { provide: VehiclesService, useValue: {
          getReservationVehicleForUpdate: async () => vehicle,
          updateFleetVehicle: async () => { written = true; },
        } },
        { provide: BranchesService, useValue: { assertActive: async () => undefined } },
        { provide: ReservationsService, useValue: {
          hasFutureConfirmedReservation: async () => true,
        } },
      ],
    }).compile();
    const service = moduleRef.get(FleetService);

    await assert.rejects(() => service.update(vehicle.id, {
      registrationPlate: '1H10002',
    }), ConflictException);
    await assert.rejects(() => service.update(vehicle.id, {
      vin: 'TMBJG7NE7L0123457',
    }), ConflictException);
    assert.equal(written, false);
  });
});

describe('FleetService booked vehicle specification changes', () => {
  it('blocks changes to reserved properties but allows future pricing changes', async () => {
    const manager = {};
    const vehicle = {
      id: '11111111-1111-4111-8111-111111111111',
      make: 'Skoda',
      model: 'Octavia',
      category: 'COMPACT',
      transmission: 'AUTOMATIC',
      fuelType: 'PETROL',
      seats: 5,
      registrationPlate: 'ABC123',
      vin: 'TMBJG7NE7L0123456',
      branchName: 'Praha',
      status: VehicleStatus.AVAILABLE,
    };
    const edits: unknown[] = [];
    const moduleRef = await Test.createTestingModule({
      providers: [
        FleetService,
        { provide: DataSource, useValue: {
          transaction: async (fn: (manager: object) => Promise<unknown>) => fn(manager),
        } },
        { provide: VehiclesService, useValue: {
          getReservationVehicleForUpdate: async () => vehicle,
          updateFleetVehicle: async (_id: string, dto: unknown) => { edits.push(dto); },
        } },
        { provide: BranchesService, useValue: { assertActive: async () => undefined } },
        { provide: ReservationsService, useValue: { hasFutureConfirmedReservation: async () => true } },
      ],
    }).compile();
    const service = moduleRef.get(FleetService);
    await assert.rejects(() => service.update(vehicle.id, { seats: 4 }), ConflictException);
    await assert.rejects(() => service.update(vehicle.id, { model: 'Fabia' }), ConflictException);
    await service.update(vehicle.id, { dailyRate: 1400 });
    assert.deepEqual(edits, [{ dailyRate: 1400 }]);
  });
});
