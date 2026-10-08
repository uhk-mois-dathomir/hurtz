import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { VehicleBlock } from '../entities/vehicle-block.entity';

@Injectable()
export class VehicleBlocksRepository {
  constructor(@InjectRepository(VehicleBlock) private readonly repository: Repository<VehicleBlock>) {}

  hasOverlap(manager: EntityManager, vehicleId: string, startAt: Date, endAt: Date): Promise<boolean> {
    return manager.getRepository(VehicleBlock).createQueryBuilder('block')
      .where('block.vehicleId = :vehicleId', { vehicleId })
      .andWhere('block.startAt < :endAt', { endAt })
      .andWhere('block.endAt > :startAt', { startAt })
      .getExists();
  }

  listByVehicle(vehicleId: string): Promise<VehicleBlock[]> {
    return this.repository.find({ where: { vehicleId }, order: { startAt: 'ASC' } });
  }

  async insert(manager: EntityManager, vehicleId: string, startAt: Date, endAt: Date, reason: string): Promise<VehicleBlock> {
    const repository = manager.getRepository(VehicleBlock);
    return repository.save(repository.create({ vehicleId, startAt, endAt, reason }));
  }

  async delete(manager: EntityManager, id: string, vehicleId: string): Promise<boolean> {
    const result = await manager.getRepository(VehicleBlock).delete({ id, vehicleId });
    return (result.affected ?? 0) > 0;
  }
}
