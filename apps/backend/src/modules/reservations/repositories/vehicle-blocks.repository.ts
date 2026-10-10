import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { VehicleBlock } from '../entities/vehicle-block.entity';

@Injectable()
export class VehicleBlocksRepository {
  constructor(
    @InjectRepository(VehicleBlock) private readonly repository: Repository<VehicleBlock>,
  ) {}

  findById(manager: EntityManager, id: string, vehicleId: string): Promise<VehicleBlock | null> {
    return manager.getRepository(VehicleBlock).findOneBy({ id, vehicleId });
  }

  hasOverlap(
    manager: EntityManager,
    vehicleId: string,
    startAt: Date,
    endAt: Date,
  ): Promise<boolean> {
    return manager
      .getRepository(VehicleBlock)
      .createQueryBuilder('block')
      .where('block.vehicleId = :vehicleId', { vehicleId })
      .andWhere('block.startAt < :endAt', { endAt })
      .andWhere('block.endAt > :startAt', { startAt })
      .getExists();
  }

  async findActiveVehicleIds(vehicleIds: readonly string[], now: Date): Promise<Set<string>> {
    if (vehicleIds.length === 0) return new Set<string>();

    const rows = await this.repository
      .createQueryBuilder('block')
      .select('block.vehicleId', 'vehicleId')
      .distinct(true)
      .where('block.vehicleId IN (:...vehicleIds)', { vehicleIds })
      .andWhere('block.startAt <= :now', { now })
      .andWhere('block.endAt > :now', { now })
      .getRawMany<{ vehicleId: string }>();
    return new Set(rows.map((row) => row.vehicleId));
  }

  listByVehicle(vehicleId: string): Promise<VehicleBlock[]> {
    return this.repository.find({ where: { vehicleId }, order: { startAt: 'ASC' } });
  }

  async insert(
    manager: EntityManager,
    vehicleId: string,
    startAt: Date,
    endAt: Date,
    reason: string,
  ): Promise<VehicleBlock> {
    const repository = manager.getRepository(VehicleBlock);
    return repository.save(repository.create({ vehicleId, startAt, endAt, reason }));
  }

  async delete(
    manager: EntityManager,
    id: string,
    vehicleId: string,
  ): Promise<VehicleBlock | null> {
    const repository = manager.getRepository(VehicleBlock);
    const block = await repository.findOne({
      where: { id, vehicleId },
      lock: { mode: 'pessimistic_write' },
    });
    if (block === null) return null;

    const result = await repository.delete({ id, vehicleId });
    return result.affected === 1 ? block : null;
  }
}
