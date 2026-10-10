import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { ReservationCharge } from '../entities/reservation-charge.entity';
@Injectable()
export class ReservationChargesRepository {
  constructor(
    @InjectRepository(ReservationCharge) private readonly repository: Repository<ReservationCharge>,
  ) {}
  list(reservationId: string, manager?: EntityManager): Promise<ReservationCharge[]> {
    return (manager?.getRepository(ReservationCharge) ?? this.repository).find({
      where: { reservationId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
  }
  async total(manager: EntityManager, reservationId: string): Promise<number> {
    const row = await manager
      .getRepository(ReservationCharge)
      .createQueryBuilder('charge')
      .select('COALESCE(SUM(charge.amount), 0)', 'total')
      .where('charge.reservationId = :reservationId', { reservationId })
      .andWhere('charge.voidedAt IS NULL')
      .getRawOne<{ total: string }>();
    return Number(row?.total ?? 0);
  }
  insert(
    manager: EntityManager,
    input: Omit<ReservationCharge, 'id' | 'createdAt' | 'source'> & {
      source?: ReservationCharge['source'];
    },
  ): Promise<ReservationCharge> {
    const repository = manager.getRepository(ReservationCharge);
    return repository.save(repository.create(input));
  }
  findForUpdate(
    manager: EntityManager,
    id: string,
    reservationId: string,
  ): Promise<ReservationCharge | null> {
    return manager
      .getRepository(ReservationCharge)
      .findOne({ where: { id, reservationId }, lock: { mode: 'pessimistic_write' } });
  }
  save(manager: EntityManager, charge: ReservationCharge): Promise<ReservationCharge> {
    return manager.getRepository(ReservationCharge).save(charge);
  }
}
