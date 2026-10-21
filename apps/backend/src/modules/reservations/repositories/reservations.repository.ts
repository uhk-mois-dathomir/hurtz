import { ReservationAmendment } from '../entities/reservation-amendment.entity';
import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository, SelectQueryBuilder } from 'typeorm';

import {
  Reservation,
  ReservationStatus,
  type ReservationVehicleSnapshot,
} from '../entities/reservation.entity';
import { ReservationCharge } from '../entities/reservation-charge.entity';
import type { ReturnCharge } from '../domain/return-charges';
import { ReservationIdempotency } from '../entities/reservation-idempotency.entity';

interface ReservationInsert {
  readonly pickupBranchId: string;
  readonly returnBranchId: string;
  readonly pickupBranchNameSnapshot: string;
  readonly returnBranchNameSnapshot: string;
  readonly vehicleId: string;
  readonly vehicleSnapshot: ReservationVehicleSnapshot;
  readonly customerUserId: string;
  readonly customerName: string;
  readonly customerEmail: string;
  readonly startAt: Date;
  readonly endAt: Date;
  readonly dailyRateSnapshot: number;
  readonly rentalDays: number;
  readonly currency: string;
  readonly includedKmSnapshot: number | null;
  readonly extraKmRateSnapshot: number;
  readonly lateReturnHourlyRateSnapshot: number;
  readonly totalPrice: number;
  readonly depositAmountSnapshot: number;
}

export interface AdminReservationsFilter {
  readonly page: number;
  readonly limit: number;
  readonly status?: ReservationStatus;
  readonly query?: string;
  readonly startFrom?: Date;
  readonly startTo?: Date;
  /** Newest first by default; ascending serves the "next pick-ups" view. */
  readonly order?: 'ASC' | 'DESC';
}

export interface RevenueByCurrency {
  readonly currency: string;
  readonly amount: number;
}

export interface ReservationAdminStats {
  readonly totalReservations: number;
  readonly activeReservations: number;
  readonly todayPickups: number;
  /** CZK-only metric kept for the existing dashboard contract. */
  readonly bookedRevenue: number;
  readonly bookedRevenueByCurrency: readonly RevenueByCurrency[];
}

const ACTIVE_STATUSES = [ReservationStatus.CONFIRMED] as const;

@Injectable()
export class ReservationsRepository {
  constructor(
    @InjectRepository(Reservation)
    private readonly repository: Repository<Reservation>,
  ) {}

  async deleteExpiredIdempotencyKeys(cutoff: Date, limit: number): Promise<number> {
    const expiredIds = this.repository.manager
      .getRepository(ReservationIdempotency)
      .createQueryBuilder('request')
      .select('request.id')
      .where('request.createdAt < :cutoff', { cutoff })
      .andWhere('request.reservationId IS NOT NULL')
      .orderBy('request.createdAt', 'ASC')
      .addOrderBy('request.id', 'ASC')
      .limit(limit);

    const deleted = await this.repository.manager
      .getRepository(ReservationIdempotency)
      .createQueryBuilder()
      .delete()
      .where(`id IN (${expiredIds.getQuery()})`)
      .setParameters(expiredIds.getParameters())
      .execute();
    return deleted.affected ?? 0;
  }

  async claimIdempotencyKey(
    manager: EntityManager,
    userId: string,
    key: string,
    requestHash: string,
  ): Promise<string | null> {
    const repository = manager.getRepository(ReservationIdempotency);
    // PostgreSQL waits for a concurrent insertion of the same unique key.
    // Both claim and booking complete in a single transaction.
    await repository
      .createQueryBuilder()
      .insert()
      .values({ userId, key, requestHash, reservationId: null })
      .orIgnore()
      .execute();

    const request = await repository
      .createQueryBuilder('request')
      .setLock('pessimistic_write')
      .where('request.userId = :userId AND request.key = :key', { userId, key })
      .getOneOrFail();
    if (request.requestHash !== requestHash) {
      throw new ConflictException(
        'Idempotency-Key was already used with different reservation details',
      );
    }
    if (request.reservationId !== null) return request.reservationId;
    return null;
  }

  async completeIdempotencyKey(
    manager: EntityManager,
    userId: string,
    key: string,
    reservationId: string,
  ): Promise<void> {
    await manager.getRepository(ReservationIdempotency).update({ userId, key }, { reservationId });
  }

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

  async findPreviousReturnBranch(
    manager: EntityManager,
    vehicleId: string,
    startAt: Date,
    excludedId?: string,
  ): Promise<string | null> {
    const query = manager
      .getRepository(Reservation)
      .createQueryBuilder('reservation')
      .select(['reservation.id', 'reservation.returnBranchId'])
      .where('reservation.vehicleId = :vehicleId AND reservation.status = :status', {
        vehicleId,
        status: ReservationStatus.CONFIRMED,
      })
      .andWhere('reservation.endAt <= :startAt', { startAt });
    if (excludedId !== undefined) query.andWhere('reservation.id <> :excludedId', { excludedId });
    const previous = await query.orderBy('reservation.endAt', 'DESC').take(1).getOne();
    return previous?.returnBranchId ?? null;
  }

  async hasFollowingBranchConflict(
    manager: EntityManager,
    vehicleId: string,
    endAt: Date,
    branchId: string,
    excludedId: string,
  ): Promise<boolean> {
    const next = await manager
      .getRepository(Reservation)
      .createQueryBuilder('reservation')
      .select(['reservation.id', 'reservation.pickupBranchId'])
      .where('reservation.vehicleId = :vehicleId AND reservation.status = :status', {
        vehicleId,
        status: ReservationStatus.CONFIRMED,
      })
      .andWhere('reservation.startAt >= :endAt AND reservation.id <> :excludedId', {
        endAt,
        excludedId,
      })
      .orderBy('reservation.startAt', 'ASC')
      .take(1)
      .getOne();
    return next !== null && next.pickupBranchId !== branchId;
  }

  async hasBranchConflict(
    manager: EntityManager,
    vehicleId: string,
    startAt: Date,
    endAt: Date,
    pickupBranchId: string,
    returnBranchId: string,
    excludedId?: string,
  ): Promise<boolean> {
    const repository = manager.getRepository(Reservation);
    const queries = [
      repository
        .createQueryBuilder('reservation')
        .select(['reservation.id', 'reservation.returnBranchId'])
        .where('reservation.vehicleId = :vehicleId AND reservation.status = :status', {
          vehicleId,
          status: ReservationStatus.CONFIRMED,
        })
        .andWhere('reservation.endAt <= :startAt', { startAt })
        .orderBy('reservation.endAt', 'DESC')
        .take(1),
      repository
        .createQueryBuilder('reservation')
        .select(['reservation.id', 'reservation.pickupBranchId'])
        .where('reservation.vehicleId = :vehicleId AND reservation.status = :status', {
          vehicleId,
          status: ReservationStatus.CONFIRMED,
        })
        .andWhere('reservation.startAt >= :endAt', { endAt })
        .orderBy('reservation.startAt', 'ASC')
        .take(1),
    ] as const;
    if (excludedId !== undefined) {
      for (const query of queries) query.andWhere('reservation.id <> :excludedId', { excludedId });
    }
    const [previous, next] = await Promise.all([queries[0].getOne(), queries[1].getOne()]);
    return (
      (previous !== null && previous.returnBranchId !== pickupBranchId) ||
      (next !== null && next.pickupBranchId !== returnBranchId)
    );
  }

  async hasOverlap(
    manager: EntityManager,
    vehicleId: string,
    startAt: Date,
    endAt: Date,
    excludedId?: string,
  ): Promise<boolean> {
    const query = manager
      .getRepository(Reservation)
      .createQueryBuilder('reservation')
      .where('reservation.vehicleId = :vehicleId', { vehicleId })
      .andWhere('reservation.status IN (:...statuses)', { statuses: ACTIVE_STATUSES })
      .andWhere('reservation.startAt < :endAt', { endAt })
      .andWhere('reservation.endAt > :startAt', { startAt });
    if (excludedId !== undefined) query.andWhere('reservation.id <> :excludedId', { excludedId });
    return query.getExists();
  }

  hasOverdueOpenRental(manager: EntityManager, vehicleId: string, now: Date): Promise<boolean> {
    return manager
      .getRepository(Reservation)
      .createQueryBuilder('reservation')
      .where('reservation.vehicleId = :vehicleId', { vehicleId })
      .andWhere('reservation.pickupAt IS NOT NULL')
      .andWhere('reservation.returnAt IS NULL')
      .andWhere('reservation.endAt <= :now', { now })
      .getExists();
  }

  async create(manager: EntityManager, input: ReservationInsert): Promise<Reservation> {
    const repository = manager.getRepository(Reservation);
    const reservation = repository.create({
      ...input,
      status: ReservationStatus.CONFIRMED,
      pickupAt: null,
      pickupOdometerKm: null,
      returnAt: null,
      returnOdometerKm: null,
    });
    return repository.save(reservation);
  }

  async findById(id: string, manager?: EntityManager): Promise<Reservation | null> {
    return (manager?.getRepository(Reservation) ?? this.repository).findOne({
      where: { id },
      relations: { vehicle: true },
    });
  }

  async findByIdForUpdate(manager: EntityManager, id: string): Promise<Reservation | null> {
    return manager
      .getRepository(Reservation)
      .createQueryBuilder('reservation')
      .setLock('pessimistic_write')
      .where('reservation.id = :id', { id })
      .getOne();
  }

  countByCustomerUserId(customerUserId: string): Promise<number> {
    return this.repository.count({ where: { customerUserId } });
  }

  countOverdueRentals(now: Date): Promise<number> {
    return this.repository
      .createQueryBuilder('reservation')
      .where('reservation.status = :status', { status: ReservationStatus.CONFIRMED })
      .andWhere('reservation.pickupAt IS NOT NULL')
      .andWhere('reservation.returnAt IS NULL')
      .andWhere('reservation.endAt < :now', { now })
      .getCount();
  }

  async findByCustomerUserId(
    customerUserId: string,
    page = 1,
    limit = 100,
  ): Promise<Reservation[]> {
    return this.repository.find({
      where: { customerUserId },
      relations: { vehicle: true },
      order: { startAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
  }

  async hasFutureConfirmedReservation(
    vehicleId: string,
    now: Date,
    manager?: EntityManager,
  ): Promise<boolean> {
    return (manager?.getRepository(Reservation) ?? this.repository)
      .createQueryBuilder('reservation')
      .where('reservation.vehicleId = :vehicleId', { vehicleId })
      .andWhere('reservation.status = :status', {
        status: ReservationStatus.CONFIRMED,
      })
      .andWhere('reservation.endAt > :now', { now })
      .getExists();
  }

  findOverdueRentals(now: Date, page = 1, limit = 100): Promise<Reservation[]> {
    return this.repository
      .createQueryBuilder('reservation')
      .innerJoinAndSelect('reservation.vehicle', 'vehicle')
      .where('reservation.status = :status', { status: ReservationStatus.CONFIRMED })
      .andWhere('reservation.pickupAt IS NOT NULL')
      .andWhere('reservation.returnAt IS NULL')
      .andWhere('reservation.endAt < :now', { now })
      .orderBy('reservation.endAt', 'ASC')
      .addOrderBy('reservation.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit)
      .getMany();
  }

  private buildAdminQuery(filter: AdminReservationsFilter): SelectQueryBuilder<Reservation> {
    const query = this.repository
      .createQueryBuilder('reservation')
      .innerJoinAndSelect('reservation.vehicle', 'vehicle');

    if (filter.status !== undefined) {
      query.andWhere('reservation.status = :status', { status: filter.status });
    }

    const searchText = filter.query?.trim();
    if (searchText) {
      query.andWhere(
        "concat_ws(' ', reservation.customerName, reservation.customerEmail, vehicle.make, vehicle.model) ILIKE :searchText",
        { searchText: `%${searchText}%` },
      );
    }
    if (filter.startFrom !== undefined) {
      query.andWhere('reservation.startAt >= :startFrom', { startFrom: filter.startFrom });
    }
    if (filter.startTo !== undefined) {
      query.andWhere('reservation.startAt <= :startTo', { startTo: filter.startTo });
    }
    return query;
  }

  countForAdmin(filter: AdminReservationsFilter): Promise<number> {
    return this.buildAdminQuery(filter).getCount();
  }

  findForAdmin(filter: AdminReservationsFilter): Promise<Reservation[]> {
    const order = filter.order ?? 'DESC';
    return this.buildAdminQuery(filter)
      .orderBy('reservation.startAt', order)
      .addOrderBy('reservation.id', order)
      .skip((filter.page - 1) * filter.limit)
      .take(filter.limit)
      .getMany();
  }

  async getAdminStats(dayStart: Date, dayEnd: Date): Promise<ReservationAdminStats> {
    const row = await this.repository
      .createQueryBuilder('reservation')
      .select('COUNT(reservation.id)', 'totalReservations')
      .addSelect(
        'COUNT(reservation.id) FILTER (WHERE reservation.status = :confirmedStatus)',
        'activeReservations',
      )
      .addSelect(
        `COUNT(reservation.id) FILTER (
          WHERE reservation.status = :confirmedStatus
            AND reservation.startAt >= :dayStart
            AND reservation.startAt < :dayEnd
        )`,
        'todayPickups',
      )
      .addSelect(
        `COALESCE(SUM(reservation.totalPrice) FILTER (
          WHERE reservation.status NOT IN (:cancelledStatus, :noShowStatus)
            AND reservation.currency = :baseCurrency
        ), 0)`,
        'bookedRevenue',
      )
      .setParameters({
        confirmedStatus: ReservationStatus.CONFIRMED,
        cancelledStatus: ReservationStatus.CANCELLED,
        noShowStatus: ReservationStatus.NO_SHOW,
        dayStart,
        dayEnd,
        baseCurrency: 'CZK',
      })
      .getRawOne<{
        totalReservations: string;
        activeReservations: string;
        todayPickups: string;
        bookedRevenue: string;
      }>();

    const revenues = await this.repository
      .createQueryBuilder('reservation')
      .select('reservation.currency', 'currency')
      .addSelect('COALESCE(SUM(reservation.totalPrice), 0)', 'amount')
      .where('reservation.status NOT IN (:...excludedStatuses)', {
        excludedStatuses: [ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW],
      })
      .groupBy('reservation.currency')
      .orderBy('reservation.currency', 'ASC')
      .getRawMany<{ currency: string; amount: string }>();

    return {
      totalReservations: Number(row?.totalReservations ?? 0),
      activeReservations: Number(row?.activeReservations ?? 0),
      todayPickups: Number(row?.todayPickups ?? 0),
      bookedRevenue: Number(row?.bookedRevenue ?? 0),
      bookedRevenueByCurrency: revenues.map(({ currency, amount }) => ({
        currency: currency.trim(),
        amount: Number(amount),
      })),
    };
  }

  async findChargesTotal(manager: EntityManager, reservationId: string): Promise<number> {
    const row = await manager
      .getRepository(ReservationCharge)
      .createQueryBuilder('charge')
      .select('COALESCE(SUM(charge.amount), 0)', 'total')
      .where('charge.reservationId = :reservationId AND charge.voidedAt IS NULL', { reservationId })
      .getRawOne<{ total: string }>();
    return Number(row?.total ?? 0);
  }

  async insertReturnCharges(
    manager: EntityManager,
    reservationId: string,
    currency: string,
    actorUserId: string,
    charges: ReturnCharge[],
  ): Promise<void> {
    await manager.getRepository(ReservationCharge).insert(
      charges.map((charge) => ({
        ...charge,
        reservationId,
        currency,
        recordedBy: actorUserId,
        voidedAt: null,
        voidedBy: null,
      })),
    );
  }

  async save(reservation: Reservation): Promise<Reservation> {
    return this.repository.save(reservation);
  }

  async recordAmendment(
    manager: EntityManager,
    input: Omit<ReservationAmendment, 'id' | 'transactionId' | 'createdAt'>,
  ): Promise<void> {
    await manager.getRepository(ReservationAmendment).insert(input);
  }

  async saveWithManager(manager: EntityManager, reservation: Reservation): Promise<Reservation> {
    return manager.getRepository(Reservation).save(reservation);
  }
}
