import { TransactionHost } from '@nestjs-cls/transactional';
import { createTestTransactionHost } from '../../../common/testing/transaction-host';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource, EntityManager } from 'typeorm';
import { AuditService } from '../../audit/services/audit.service';
import { VehicleBlocksService } from '../../reservations/services/vehicle-blocks.service';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { VehicleStatus } from '../../vehicles/entities/vehicle.entity';
import { VehicleServiceRecord } from '../entities/vehicle-service-record.entity';
import { VehicleServiceRecordsRepository } from '../repositories/vehicle-service-records.repository';
import { VehicleServiceRecordsService } from '../services/vehicle-service-records.service';
import type { CreateVehicleServiceRecordDto } from '../dto/create-vehicle-service-record.dto';

async function fixture(status = VehicleStatus.AVAILABLE): Promise<VehicleServiceRecordsService> {
  const manager = new EntityManager(new DataSource({ type: 'postgres' }));
  const module = await Test.createTestingModule({
    providers: [
      VehicleServiceRecordsService,
      {
        provide: TransactionHost,
        useValue: createTestTransactionHost({
          transaction: (run: (manager: EntityManager) => Promise<unknown>) => run(manager),
        }),
      },
      {
        provide: VehiclesService,
        useValue: {
          getReservationVehicleForUpdate: async () => ({
            status,
            currency: 'CZK',
            odometerKm: 100,
          }),
          updateFleetVehicle: async () => undefined,
        },
      },
      {
        provide: VehicleBlocksService,
        useValue: { getVehicleBlockForServiceRecord: async () => ({ startAt: new Date() }) },
      },
      {
        provide: VehicleServiceRecordsRepository,
        useValue: {
          insert: async (input: Omit<VehicleServiceRecord, 'id' | 'createdAt'>) =>
            Object.assign(new VehicleServiceRecord(), input, {
              id: 'record',
              createdAt: new Date(),
            }),
        },
      },
      { provide: AuditService, useValue: { record: async () => undefined } },
    ],
  }).compile();
  return module.get(VehicleServiceRecordsService);
}
function input(): CreateVehicleServiceRecordDto {
  return {
    completedAt: new Date(Date.now() - 60000),
    result: 'Inspection completed',
    cost: 0,
    odometerKm: 100,
  };
}
describe('VehicleServiceRecordsService', () => {
  it('prevents a service completion from changing a currently rented vehicle', async () => {
    const service = await fixture(VehicleStatus.RENTED);
    await assert.rejects(service.create('vehicle', input(), 'admin'), ConflictException);
  });
  it('rejects future completions and completions before the linked planned service', async () => {
    const service = await fixture();
    await assert.rejects(
      service.create('vehicle', { ...input(), completedAt: new Date(Date.now() + 60000) }, 'admin'),
      BadRequestException,
    );
    await assert.rejects(
      service.create('vehicle', { ...input(), vehicleBlockId: 'block' }, 'admin'),
      BadRequestException,
    );
  });
  it('allows a free inspection and obtains its currency from the vehicle', async () => {
    const service = await fixture();
    const record = await service.create('vehicle', input(), 'admin');
    assert.equal(record.cost, 0);
    assert.equal(record.currency, 'CZK');
  });
});
