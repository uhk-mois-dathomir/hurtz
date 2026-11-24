import { TransactionHost } from '@nestjs-cls/transactional';
import { createTestTransactionHost } from '../../../common/testing/transaction-host';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { QueryFailedError } from 'typeorm';

import { AuditService } from '../../audit/services/audit.service';
import { BranchesService } from '../../branches/services/branches.service';
import { ReservationsService } from '../../reservations/services/reservations.service';
import { VehicleBlocksService } from '../../reservations/services/vehicle-blocks.service';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { VehicleStatus } from '../../vehicles/entities/vehicle.entity';
import { FleetService } from '../services/fleet.service';

function uniqueViolation(constraint = 'idx_vehicles_registration_plate'): QueryFailedError {
  return new QueryFailedError(
    'INSERT vehicles',
    [],
    Object.assign(new Error('Database constraint violation'), {
      code: '23505',
      constraint,
    }),
  );
}

describe('FleetService unique registration plate errors', () => {
  it('returns conflict rather than internal error for duplicate plate on create', async () => {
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
            createFleetVehicle: async () => {
              throw uniqueViolation();
            },
          },
        },
        {
          provide: ReservationsService,
          useValue: { hasFutureConfirmedReservation: async () => false },
        },
        {
          provide: BranchesService,
          useValue: {
            getActiveByName: async () => ({ name: 'Praha', latitude: null, longitude: null }),
          },
        },
        {
          provide: VehicleBlocksService,
          useValue: { findActiveMaintenanceVehicleIds: async () => new Set() },
        },
      ],
    }).compile();
    await assert.rejects(
      () => moduleRef.get(FleetService).create({ branchName: 'Praha' } as never),
      ConflictException,
    );
  });

  it('maps a duplicate VIN to HTTP conflict when creating a car', async () => {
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
            createFleetVehicle: async () => {
              throw uniqueViolation('idx_vehicles_vin');
            },
          },
        },
        {
          provide: ReservationsService,
          useValue: { hasFutureConfirmedReservation: async () => false },
        },
        {
          provide: BranchesService,
          useValue: {
            getActiveByName: async () => ({ name: 'Praha', latitude: null, longitude: null }),
          },
        },
        {
          provide: VehicleBlocksService,
          useValue: { findActiveMaintenanceVehicleIds: async () => new Set() },
        },
      ],
    }).compile();
    await assert.rejects(
      () =>
        moduleRef
          .get(FleetService)
          .create({ branchName: 'Praha', vin: 'TMBJG7NE7L0123456' } as never),
      ConflictException,
    );
  });

  it('returns conflict rather than internal error for duplicate plate on update', async () => {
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
            getReservationVehicleForUpdate: async () => ({
              status: VehicleStatus.AVAILABLE,
              branchName: 'Praha',
            }),
            updateFleetVehicle: async () => {
              throw uniqueViolation();
            },
          },
        },
        {
          provide: ReservationsService,
          useValue: { hasFutureConfirmedReservation: async () => false },
        },
        { provide: BranchesService, useValue: {} },
        {
          provide: VehicleBlocksService,
          useValue: { findActiveMaintenanceVehicleIds: async () => new Set() },
        },
      ],
    }).compile();
    await assert.rejects(
      () =>
        moduleRef
          .get(FleetService)
          .update('11111111-1111-4111-8111-111111111111', { registrationPlate: 'ABC123' }),
      ConflictException,
    );
  });

  it('maps a duplicate VIN to HTTP conflict when editing a car', async () => {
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
            getReservationVehicleForUpdate: async () => ({
              status: VehicleStatus.AVAILABLE,
              branchName: 'Praha',
            }),
            updateFleetVehicle: async () => {
              throw uniqueViolation('idx_vehicles_vin');
            },
          },
        },
        {
          provide: ReservationsService,
          useValue: { hasFutureConfirmedReservation: async () => false },
        },
        { provide: BranchesService, useValue: {} },
        {
          provide: VehicleBlocksService,
          useValue: { findActiveMaintenanceVehicleIds: async () => new Set() },
        },
      ],
    }).compile();
    await assert.rejects(
      () =>
        moduleRef
          .get(FleetService)
          .update('11111111-1111-4111-8111-111111111111', { vin: 'TMBJG7NE7L0123456' }),
      ConflictException,
    );
  });
});
