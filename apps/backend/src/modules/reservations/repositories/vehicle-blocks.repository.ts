import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import type { Repository } from 'typeorm';

import { VehicleBlock } from '../entities/vehicle-block.entity';

@Injectable()
export class VehicleBlocksRepository {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  private get repository(): Repository<VehicleBlock> {
    return this.txHost.tx.getRepository(VehicleBlock);
  }

  findById(id: string, vehicleId: string): Promise<VehicleBlock | null> {
    return this.repository.findOneBy({ id, vehicleId });
  }

  hasOverlap(vehicleId: string, startAt: Date, endAt: Date): Promise<boolean> {
    return this.repository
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

  listOverlapping(
    vehicleIds: readonly string[],
    startAt: Date,
    endAt: Date,
  ): Promise<VehicleBlock[]> {
    if (vehicleIds.length === 0) return Promise.resolve([]);
    return this.repository
      .createQueryBuilder('block')
      .where('block.vehicleId IN (:...vehicleIds)', { vehicleIds })
      .andWhere('block.startAt < :endAt AND block.endAt > :startAt', { startAt, endAt })
      .orderBy('block.startAt', 'ASC')
      .getMany();
  }

  listUpcoming(now: Date): Promise<VehicleBlock[]> {
    return this.repository
      .createQueryBuilder('block')
      .where('block.endAt > :now', { now })
      .orderBy('block.startAt', 'ASC')
      .addOrderBy('block.id', 'ASC')
      .take(5)
      .getMany();
  }

  listByVehicle(vehicleId: string): Promise<VehicleBlock[]> {
    return this.repository.find({ where: { vehicleId }, order: { startAt: 'ASC' } });
  }

  async insert(
    vehicleId: string,
    startAt: Date,
    endAt: Date,
    reason: string,
  ): Promise<VehicleBlock> {
    const repository = this.repository;
    return repository.save(repository.create({ vehicleId, startAt, endAt, reason }));
  }

  async delete(id: string, vehicleId: string): Promise<VehicleBlock | null> {
    const repository = this.repository;
    const block = await repository.findOne({
      where: { id, vehicleId },
      lock: { mode: 'pessimistic_write' },
    });
    if (block === null) return null;

    const result = await repository.delete({ id, vehicleId });
    return result.affected === 1 ? block : null;
  }
}
