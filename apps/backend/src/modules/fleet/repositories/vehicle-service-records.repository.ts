import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { VehicleServiceRecord } from '../entities/vehicle-service-record.entity';
@Injectable()
export class VehicleServiceRecordsRepository {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  private get repository(): Repository<VehicleServiceRecord> {
    return this.txHost.tx.getRepository(VehicleServiceRecord);
  }

  list(
    vehicleId: string,
    page: number,
    limit: number,
    includeTotal = true,
  ): Promise<VehicleServiceRecord[]> {
    return this.repository.find({
      where: { vehicleId },
      order: { completedAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit + (includeTotal ? 0 : 1),
    });
  }
  count(vehicleId: string): Promise<number> {
    return this.repository.countBy({ vehicleId });
  }
  insert(input: Omit<VehicleServiceRecord, 'id' | 'createdAt'>): Promise<VehicleServiceRecord> {
    const repository = this.txHost.tx.getRepository(VehicleServiceRecord);
    return repository.save(repository.create(input));
  }
}
