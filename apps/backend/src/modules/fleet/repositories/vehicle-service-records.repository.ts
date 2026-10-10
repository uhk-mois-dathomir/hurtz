import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { VehicleServiceRecord } from '../entities/vehicle-service-record.entity';
@Injectable()
export class VehicleServiceRecordsRepository {
  constructor(
    @InjectRepository(VehicleServiceRecord)
    private readonly repository: Repository<VehicleServiceRecord>,
  ) {}
  list(vehicleId: string, page: number, limit: number): Promise<[VehicleServiceRecord[], number]> {
    return this.repository.findAndCount({
      where: { vehicleId },
      order: { completedAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }
  insert(
    manager: EntityManager,
    input: Omit<VehicleServiceRecord, 'id' | 'createdAt'>,
  ): Promise<VehicleServiceRecord> {
    const repository = manager.getRepository(VehicleServiceRecord);
    return repository.save(repository.create(input));
  }
}
