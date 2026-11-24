import { TransactionHost } from '@nestjs-cls/transactional';
import { createTestTransactionHost } from '../../../common/testing/transaction-host';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { AuditService } from '../../audit/services/audit.service';
import { BranchesService } from '../../branches/services/branches.service';
import { ReservationsService } from '../../reservations/services/reservations.service';
import { VehicleBlocksService } from '../../reservations/services/vehicle-blocks.service';
import {
  FuelType,
  Transmission,
  VehicleCategory,
  VehicleStatus,
} from '../../vehicles/entities/vehicle.entity';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { FleetService } from '../services/fleet.service';

describe('FleetService', () => {
  it('checks future reservations under the vehicle row lock before maintenance', async () => {
    const steps: string[] = [];
    const manager = {};
    const moduleRef = await Test.createTestingModule({
      providers: [
        FleetService,
        { provide: AuditService, useValue: { record: async () => undefined } },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (callback: (manager: object) => Promise<unknown>) => {
              steps.push('begin');
              const result: unknown = await callback(manager);
              steps.push('commit');
              return result;
            },
          }),
        },
        {
          provide: VehiclesService,
          useValue: {
            getReservationVehicleForUpdate: async () => {
              steps.push('lock');
              return { id: 'vehicle' };
            },
            updateFleetVehicle: async () => {
              steps.push('update');
            },
          },
        },
        {
          provide: ReservationsService,
          useValue: {
            hasFutureConfirmedReservation: async () => {
              assert.equal(TransactionHost.getInstance().tx, manager);
              steps.push('check');
              return true;
            },
          },
        },
        { provide: BranchesService, useValue: { assertActive: async () => undefined } },
        {
          provide: VehicleBlocksService,
          useValue: { findActiveMaintenanceVehicleIds: async () => new Set() },
        },
      ],
    }).compile();

    const service = moduleRef.get(FleetService);
    await assert.rejects(
      () =>
        service.update('11111111-1111-4111-8111-111111111111', {
          status: VehicleStatus.MAINTENANCE,
        }),
      ConflictException,
    );
    assert.deepEqual(steps, ['begin', 'lock', 'check']);
  });

  it('rejects branch moves with upcoming reservations and odometer changes while rented', async () => {
    const manager = {};
    const calls: string[] = [];
    const vehicle = {
      id: '11111111-1111-4111-8111-111111111111',
      status: VehicleStatus.AVAILABLE,
      branchName: 'Original',
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        FleetService,
        { provide: AuditService, useValue: { record: async () => undefined } },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (action: (manager: object) => Promise<unknown>) => action(manager),
          }),
        },
        {
          provide: VehiclesService,
          useValue: {
            getReservationVehicleForUpdate: async () => vehicle,
            updateFleetVehicle: async () => {
              calls.push('update');
            },
          },
        },
        {
          provide: BranchesService,
          useValue: {
            assertActive: async () => {
              calls.push('branch');
            },
          },
        },
        {
          provide: ReservationsService,
          useValue: {
            hasFutureConfirmedReservation: async () => true,
          },
        },
        {
          provide: VehicleBlocksService,
          useValue: { findActiveMaintenanceVehicleIds: async () => new Set() },
        },
      ],
    }).compile();
    const service = moduleRef.get(FleetService);
    await assert.rejects(
      () => service.update(vehicle.id, { branchName: 'Other' }),
      ConflictException,
    );
    assert.deepEqual(calls, ['branch']);
    vehicle.status = VehicleStatus.RENTED;
    await assert.rejects(
      () => service.update(vehicle.id, { odometerKm: 12000 }),
      ConflictException,
    );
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
        { provide: AuditService, useValue: { record: async () => undefined } },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (fn: (manager: object) => Promise<unknown>) => fn(manager),
          }),
        },
        {
          provide: VehiclesService,
          useValue: {
            getReservationVehicleForUpdate: async () => vehicle,
            updateFleetVehicle: async () => {
              written = true;
            },
          },
        },
        { provide: BranchesService, useValue: { assertActive: async () => undefined } },
        {
          provide: VehicleBlocksService,
          useValue: { findActiveMaintenanceVehicleIds: async () => new Set() },
        },
        {
          provide: ReservationsService,
          useValue: {
            hasFutureConfirmedReservation: async () => true,
          },
        },
      ],
    }).compile();
    const service = moduleRef.get(FleetService);

    await assert.rejects(
      () =>
        service.update(vehicle.id, {
          registrationPlate: '1H10002',
        }),
      ConflictException,
    );
    await assert.rejects(
      () =>
        service.update(vehicle.id, {
          vin: 'TMBJG7NE7L0123457',
        }),
      ConflictException,
    );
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
        { provide: AuditService, useValue: { record: async () => undefined } },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (fn: (manager: object) => Promise<unknown>) => fn(manager),
          }),
        },
        {
          provide: VehiclesService,
          useValue: {
            getReservationVehicleForUpdate: async () => vehicle,
            updateFleetVehicle: async (_id: string, dto: unknown) => {
              edits.push(dto);
            },
          },
        },
        { provide: BranchesService, useValue: { assertActive: async () => undefined } },
        {
          provide: VehicleBlocksService,
          useValue: { findActiveMaintenanceVehicleIds: async () => new Set() },
        },
        {
          provide: ReservationsService,
          useValue: { hasFutureConfirmedReservation: async () => true },
        },
      ],
    }).compile();
    const service = moduleRef.get(FleetService);
    await assert.rejects(() => service.update(vehicle.id, { seats: 4 }), ConflictException);
    await assert.rejects(() => service.update(vehicle.id, { model: 'Fabia' }), ConflictException);
    await service.update(vehicle.id, { dailyRate: 1400 });
    assert.deepEqual(edits, [{ dailyRate: 1400 }]);
  });
});

describe('FleetService effective maintenance status', () => {
  it('shows currently blocked available vehicles as maintenance in a batched fleet list', async () => {
    const availableId = '11111111-1111-4111-8111-111111111111';
    const rentedId = '22222222-2222-4222-8222-222222222222';
    const vehicles = [
      { id: availableId, status: VehicleStatus.AVAILABLE },
      { id: rentedId, status: VehicleStatus.RENTED },
    ];
    const calls: string[][] = [];
    const moduleRef = await Test.createTestingModule({
      providers: [
        FleetService,
        { provide: AuditService, useValue: { record: async () => undefined } },
        { provide: TransactionHost, useValue: createTestTransactionHost({}) },
        { provide: BranchesService, useValue: {} },
        {
          provide: VehiclesService,
          useValue: {
            listFleet: async () => vehicles,
          },
        },
        { provide: ReservationsService, useValue: {} },
        {
          provide: VehicleBlocksService,
          useValue: {
            findActiveMaintenanceVehicleIds: async (ids: string[]) => {
              calls.push(ids);
              return new Set([availableId, rentedId]);
            },
          },
        },
      ],
    }).compile();

    const result = await moduleRef.get(FleetService).list({ page: 1, limit: 10 });
    assert.deepEqual(calls, [[availableId]]);
    assert.deepEqual(
      result.map((vehicle) => vehicle.status),
      [VehicleStatus.MAINTENANCE, VehicleStatus.RENTED],
    );
    assert.equal(vehicles[0]?.status, VehicleStatus.AVAILABLE);
  });

  it('projects maintenance status in fleet detail without changing persisted state', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const vehicle = { id, status: VehicleStatus.AVAILABLE };
    const moduleRef = await Test.createTestingModule({
      providers: [
        FleetService,
        { provide: AuditService, useValue: { record: async () => undefined } },
        { provide: TransactionHost, useValue: createTestTransactionHost({}) },
        { provide: BranchesService, useValue: {} },
        { provide: VehiclesService, useValue: { getFleetVehicleById: async () => vehicle } },
        { provide: ReservationsService, useValue: {} },
        {
          provide: VehicleBlocksService,
          useValue: {
            findActiveMaintenanceVehicleIds: async () => new Set([id]),
          },
        },
      ],
    }).compile();
    const projected = await moduleRef.get(FleetService).getById(id);
    assert.equal(projected.status, VehicleStatus.MAINTENANCE);
    assert.equal(vehicle.status, VehicleStatus.AVAILABLE);
  });
});

describe('FleetService vehicle creation coordinates', () => {
  it('inherits latitude and longitude from the assigned branch when coordinates are omitted', async () => {
    const createdInputs: unknown[] = [];
    const moduleRef = await Test.createTestingModule({
      providers: [
        FleetService,
        { provide: AuditService, useValue: { record: async () => undefined } },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (callback: (manager: object) => Promise<unknown>) => callback({}),
          }),
        },
        {
          provide: VehiclesService,
          useValue: {
            createFleetVehicle: async (input: unknown) => {
              createdInputs.push(input);
              return input;
            },
          },
        },
        {
          provide: BranchesService,
          useValue: {
            getActiveByName: async () => ({
              name: 'Praha',
              latitude: 50.0832,
              longitude: 14.4356,
            }),
          },
        },
        { provide: ReservationsService, useValue: {} },
        { provide: VehicleBlocksService, useValue: {} },
      ],
    }).compile();

    const service = moduleRef.get(FleetService);
    await service.create({
      make: 'Skoda',
      model: 'Octavia',
      registrationPlate: '1AB 2345',
      vin: 'TMBJG7NE7L0123456',
      category: VehicleCategory.COMPACT,
      transmission: Transmission.MANUAL,
      fuelType: FuelType.PETROL,
      seats: 5,
      dailyRate: 1290,
      currency: 'CZK',
      status: VehicleStatus.AVAILABLE,
      odometerKm: 0,
      branchName: '  Praha  ',
    });

    assert.equal(createdInputs.length, 1);
    assert.deepEqual(createdInputs[0], {
      make: 'Skoda',
      model: 'Octavia',
      registrationPlate: '1AB 2345',
      vin: 'TMBJG7NE7L0123456',
      category: VehicleCategory.COMPACT,
      transmission: Transmission.MANUAL,
      fuelType: FuelType.PETROL,
      seats: 5,
      dailyRate: 1290,
      currency: 'CZK',
      status: VehicleStatus.AVAILABLE,
      odometerKm: 0,
      branchName: 'Praha',
      latitude: 50.0832,
      longitude: 14.4356,
    });
  });

  it('keeps explicit coordinates when provided on create', async () => {
    const createdInputs: unknown[] = [];
    const moduleRef = await Test.createTestingModule({
      providers: [
        FleetService,
        { provide: AuditService, useValue: { record: async () => undefined } },
        {
          provide: TransactionHost,
          useValue: createTestTransactionHost({
            transaction: async (callback: (manager: object) => Promise<unknown>) => callback({}),
          }),
        },
        {
          provide: VehiclesService,
          useValue: {
            createFleetVehicle: async (input: unknown) => {
              createdInputs.push(input);
              return input;
            },
          },
        },
        {
          provide: BranchesService,
          useValue: {
            getActiveByName: async () => ({
              name: 'Praha',
              latitude: 50.0832,
              longitude: 14.4356,
            }),
          },
        },
        { provide: ReservationsService, useValue: {} },
        { provide: VehicleBlocksService, useValue: {} },
      ],
    }).compile();

    const service = moduleRef.get(FleetService);
    await service.create({
      make: 'Skoda',
      model: 'Octavia',
      registrationPlate: '1AB 2345',
      vin: 'TMBJG7NE7L0123456',
      category: VehicleCategory.COMPACT,
      transmission: Transmission.MANUAL,
      fuelType: FuelType.PETROL,
      seats: 5,
      dailyRate: 1290,
      currency: 'CZK',
      status: VehicleStatus.AVAILABLE,
      odometerKm: 0,
      branchName: 'Praha',
      latitude: 49.1951,
      longitude: 16.6068,
    });

    assert.equal(createdInputs.length, 1);
    assert.deepEqual(createdInputs[0], {
      make: 'Skoda',
      model: 'Octavia',
      registrationPlate: '1AB 2345',
      vin: 'TMBJG7NE7L0123456',
      category: VehicleCategory.COMPACT,
      transmission: Transmission.MANUAL,
      fuelType: FuelType.PETROL,
      seats: 5,
      dailyRate: 1290,
      currency: 'CZK',
      status: VehicleStatus.AVAILABLE,
      odometerKm: 0,
      branchName: 'Praha',
      latitude: 49.1951,
      longitude: 16.6068,
    });
  });
});
