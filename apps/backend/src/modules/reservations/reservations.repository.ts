import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';

import { Reservation, ReservationStatus } from './entities/reservation.entity';

interface ReservationInsert {
  readonly vehicleId: string;
  readonly customerName: string;
  readonly customerEmail: string;
  readonly startAt: Date;
  readonly endAt: Date;
  readonly totalPrice: number;
}

const ACTIVE_STATUSES = [ReservationStatus.CONFIRMED] as const;

@Injectable()
export class ReservationsRepository {
  constructor(
    @InjectRepository(Reservation)
    private readonly repository: Repository<Reservation>,
  ) {}

  async findOverlappingVehicleIds(
    vehicleIds: readonly string[],
    startAt: Date,
    endAt: Date,
  ): Promise<Set<string>> {
    if (vehicleIds.length === 0) {
      return new Set<string>();
    }

    const rows = await this.repository
      .createQueryBuilder('reservation')
      .select('reservation.vehicleId', 'vehicleId')
      .distinct(true)
      .where('reservation.vehicleId IN (:...vehicleIds)', { vehicleIds })
      .andWhere('reservation.status IN (:...statuses)', { statuses: ACTIVE_STATUSES })
      .andWhere('reservation.startAt < :endAt', { endAt })
      .andWhere('reservation.endAt > :startAt', { startAt })
      .getRawMany<{ vehicleId: string }>();

    return new Set(rows.map((row) => row.vehicleId));
  }

  async hasOverlap(
    manager: EntityManager,
    vehicleId: string,
    startAt: Date,
    endAt: Date,
  ): Promise<boolean> {
    return manager
      .getRepository(Reservation)
      .createQueryBuilder('reservation')
      .where('reservation.vehicleId = :vehicleId', { vehicleId })
      .andWhere('reservation.status IN (:...statuses)', { statuses: ACTIVE_STATUSES })
      .andWhere('reservation.startAt < :endAt', { endAt })
      .andWhere('reservation.endAt > :startAt', { startAt })
      .getExists();
  }

  async create(manager: EntityManager, input: ReservationInsert): Promise<Reservation> {
    const repository = manager.getRepository(Reservation);
    const reservation = repository.create({
      ...input,
      status: ReservationStatus.CONFIRMED,
    });
    return repository.save(reservation);
  }

  async findById(id: string): Promise<Reservation | null> {
    return this.repository.findOne({
      where: { id },
      relations: { vehicle: true },
    });
  }

  async findByCustomerEmail(email: string): Promise<Reservation[]> {
    return this.repository.find({
      where: { customerEmail: email.trim().toLowerCase() },
      relations: { vehicle: true },
      order: { startAt: 'DESC' },
      take: 100,
    });
  }

  async save(reservation: Reservation): Promise<Reservation> {
    return this.repository.save(reservation);
  }
}
