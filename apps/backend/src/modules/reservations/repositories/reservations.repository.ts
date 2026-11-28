import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import type { Repository, SelectQueryBuilder } from 'typeorm';

import { findSearchAnchor } from '../../../common/database/search-anchor';
import { DEFAULT_PAGE, MAX_PAGE_LIMIT } from '../../../common/dto/pagination';
import {
  Reservation,
  ReservationStatus,
  type ReservationVehicleSnapshot,
} from '../entities/reservation.entity';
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
  readonly totalPrice: number;
}

export interface AdminReservationsFilter {
  readonly includeTotal?: boolean;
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
  readonly todayReturns: number;
  readonly overdueRentals: number;
  readonly unpaidReservations: number;
  /** CZK-only metric kept for the existing dashboard contract. */
  readonly bookedRevenue: number;
  readonly bookedRevenueByCurrency: readonly RevenueByCurrency[];
}

const ACTIVE_STATUSES = [ReservationStatus.CONFIRMED] as const;

@Injectable()
export class ReservationsRepository {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  private get repository(): Repository<Reservation> {
    return this.txHost.tx.getRepository(Reservation);
  }

  private get idempotencyRepository(): Repository<ReservationIdempotency> {
    return this.txHost.tx.getRepository(ReservationIdempotency);
  }

  async deleteExpiredIdempotencyKeys(cutoff: Date, limit: number): Promise<number> {
    const expiredIds = this.idempotencyRepository
      .createQueryBuilder('request')
      .select('request.id')
      .where('request.createdAt < :cutoff', { cutoff })
      .andWhere('request.reservationId IS NOT NULL')
      .orderBy('request.createdAt', 'ASC')
      .addOrderBy('request.id', 'ASC')
      .limit(limit);

    const deleted = await this.idempotencyRepository
      .createQueryBuilder()
      .delete()
      .where(`id IN (${expiredIds.getQuery()})`)
      .setParameters(expiredIds.getParameters())
      .execute();
    return deleted.affected ?? 0;
  }

  async claimIdempotencyKey(
    userId: string,
    key: string,
    requestHash: string,
  ): Promise<ReservationIdempotency> {
    const repository = this.idempotencyRepository;
    // PostgreSQL waits for a concurrent insertion of the same unique key.
    // Both claim and booking complete in a single transaction.
    await repository
      .createQueryBuilder()
      .insert()
      .values({ userId, key, requestHash, reservationId: null })
      .orIgnore()
      .execute();

    return repository
      .createQueryBuilder('request')
      .setLock('pessimistic_write')
      .where('request.userId = :userId AND request.key = :key', { userId, key })
      .getOneOrFail();
  }

  async completeIdempotencyKey(userId: string, key: string, reservationId: string): Promise<void> {
    await this.idempotencyRepository.update({ userId, key }, { reservationId });
  }

  async findPreviousReturnBranch(
    vehicleId: string,
    startAt: Date,
    excludedId?: string,
  ): Promise<string | null> {
    const query = this.repository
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

  private async findNextPickupBranch(
    vehicleId: string,
    endAt: Date,
    excludedId?: string,
  ): Promise<string | null> {
    const query = this.repository
      .createQueryBuilder('reservation')
      .select(['reservation.id', 'reservation.pickupBranchId'])
      .where('reservation.vehicleId = :vehicleId AND reservation.status = :status', {
        vehicleId,
        status: ReservationStatus.CONFIRMED,
      })
      .andWhere('reservation.startAt >= :endAt', { endAt });
    if (excludedId !== undefined) query.andWhere('reservation.id <> :excludedId', { excludedId });
    const next = await query.orderBy('reservation.startAt', 'ASC').take(1).getOne();
    return next?.pickupBranchId ?? null;
  }

  async hasFollowingBranchConflict(
    vehicleId: string,
    endAt: Date,
    branchId: string,
    excludedId: string,
  ): Promise<boolean> {
    const nextPickupBranch = await this.findNextPickupBranch(vehicleId, endAt, excludedId);
    return nextPickupBranch !== null && nextPickupBranch !== branchId;
  }

  async hasBranchConflict(
    vehicleId: string,
    startAt: Date,
    endAt: Date,
    pickupBranchId: string,
    returnBranchId: string,
    excludedId?: string,
  ): Promise<boolean> {
    const [previousReturnBranch, nextPickupBranch] = await Promise.all([
      this.findPreviousReturnBranch(vehicleId, startAt, excludedId),
      this.findNextPickupBranch(vehicleId, endAt, excludedId),
    ]);
    return (
      (previousReturnBranch !== null && previousReturnBranch !== pickupBranchId) ||
      (nextPickupBranch !== null && nextPickupBranch !== returnBranchId)
    );
  }

  async hasOverlap(
    vehicleId: string,
    startAt: Date,
    endAt: Date,
    excludedId?: string,
  ): Promise<boolean> {
    const query = this.repository
      .createQueryBuilder('reservation')
      .where('reservation.vehicleId = :vehicleId', { vehicleId })
      .andWhere('reservation.status IN (:...statuses)', { statuses: ACTIVE_STATUSES })
      .andWhere('LEAST(reservation.startAt, reservation.pickupAt) < :endAt', { endAt })
      .andWhere('reservation.endAt > :startAt', { startAt });
    if (excludedId !== undefined) query.andWhere('reservation.id <> :excludedId', { excludedId });
    return query.getExists();
  }

  hasOverdueOpenRental(vehicleId: string, now: Date): Promise<boolean> {
    return this.repository
      .createQueryBuilder('reservation')
      .where('reservation.vehicleId = :vehicleId', { vehicleId })
      .andWhere('reservation.pickupAt IS NOT NULL')
      .andWhere('reservation.returnAt IS NULL')
      .andWhere('reservation.endAt <= :now', { now })
      .getExists();
  }

  async create(input: ReservationInsert): Promise<Reservation> {
    const repository = this.repository;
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

  async findById(id: string): Promise<Reservation | null> {
    return this.repository.findOne({
      where: { id },
      relations: { vehicle: true },
    });
  }

  async findByIdForUpdate(id: string): Promise<Reservation | null> {
    return this.repository
      .createQueryBuilder('reservation')
      .setLock('pessimistic_write')
      .where('reservation.id = :id', { id })
      .getOne();
  }

  /** Inside an active transaction, locks the reservation row so payment writes serialize per booking. */
  findByIdForPayment(id: string): Promise<Reservation | null> {
    return this.txHost.isTransactionActive() ? this.findByIdForUpdate(id) : this.findById(id);
  }

  private customerQuery(
    customerUserId: string,
    view?: 'upcoming' | 'active' | 'history',
  ): SelectQueryBuilder<Reservation> {
    const qb = this.repository
      .createQueryBuilder('reservation')
      .where('reservation.customerUserId = :customerUserId', { customerUserId });
    if (view === 'upcoming')
      qb.andWhere('reservation.status = :confirmed AND reservation.pickupAt IS NULL', {
        confirmed: ReservationStatus.CONFIRMED,
      });
    if (view === 'active')
      qb.andWhere(
        'reservation.status = :confirmed AND reservation.pickupAt IS NOT NULL AND reservation.returnAt IS NULL',
        { confirmed: ReservationStatus.CONFIRMED },
      );
    if (view === 'history')
      qb.andWhere('reservation.status <> :confirmed', { confirmed: ReservationStatus.CONFIRMED });
    return qb;
  }

  countByCustomerUserId(
    customerUserId: string,
    view?: 'upcoming' | 'active' | 'history',
  ): Promise<number> {
    return this.customerQuery(customerUserId, view).getCount();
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
    page = DEFAULT_PAGE,
    limit = MAX_PAGE_LIMIT,
    includeTotal = true,
    view?: 'upcoming' | 'active' | 'history',
  ): Promise<Reservation[]> {
    return this.customerQuery(customerUserId, view)
      .leftJoinAndSelect('reservation.vehicle', 'vehicle')
      .orderBy('reservation.startAt', view === 'upcoming' ? 'ASC' : 'DESC')
      .addOrderBy('reservation.id', 'DESC')
      .skip((page - 1) * limit)
      .take(limit + (includeTotal ? 0 : 1))
      .getMany();
  }

  async hasFutureConfirmedReservation(vehicleId: string, now: Date): Promise<boolean> {
    return this.repository
      .createQueryBuilder('reservation')
      .where('reservation.vehicleId = :vehicleId', { vehicleId })
      .andWhere('reservation.status = :status', {
        status: ReservationStatus.CONFIRMED,
      })
      .andWhere('reservation.endAt > :now', { now })
      .getExists();
  }

  findOverdueRentals(
    now: Date,
    page = DEFAULT_PAGE,
    limit = MAX_PAGE_LIMIT,
    includeTotal = true,
  ): Promise<Reservation[]> {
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
      .take(limit + (includeTotal ? 0 : 1))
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
      const anchor = findSearchAnchor(searchText);
      if (anchor !== undefined) {
        query.andWhere(
          `reservation.id IN (
          SELECT customer_match.id FROM reservations customer_match
          WHERE (customer_match."customerName" || ' ' || customer_match."customerEmail") ILIKE :searchAnchor
          UNION
          SELECT vehicle_booking.id FROM vehicles vehicle_match
          JOIN reservations vehicle_booking ON vehicle_booking."vehicleId" = vehicle_match.id
          WHERE (vehicle_match.make || ' ' || vehicle_match.model) ILIKE :searchAnchor
        )`,
          { searchAnchor: `%${anchor}%` },
        );
      }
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
      .take(filter.limit + (filter.includeTotal === false ? 1 : 0))
      .getMany();
  }

  findUpcomingReturns(now: Date): Promise<Reservation[]> {
    return this.repository
      .createQueryBuilder('reservation')
      .leftJoinAndSelect('reservation.vehicle', 'vehicle')
      .where('reservation.status = :status', { status: ReservationStatus.CONFIRMED })
      .andWhere('reservation.pickupAt IS NOT NULL AND reservation.returnAt IS NULL')
      .andWhere(
        '(reservation.endAt >= :now OR reservation.afterHoursReturnReportedAt IS NOT NULL)',
        { now },
      )
      .orderBy('reservation.afterHoursReturnReportedAt', 'ASC', 'NULLS LAST')
      .addOrderBy('reservation.endAt', 'ASC')
      .addOrderBy('reservation.id', 'ASC')
      .take(5)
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
            AND reservation.pickupAt IS NULL
            AND reservation.startAt >= :dayStart
            AND reservation.startAt < :dayEnd
        )`,
        'todayPickups',
      )
      .addSelect(
        `COUNT(reservation.id) FILTER (WHERE reservation.status = :confirmedStatus AND reservation."returnAt" IS NULL AND reservation."endAt" >= :dayStart AND reservation."endAt" < :dayEnd)`,
        'todayReturns',
      )
      .addSelect(
        `COUNT(reservation.id) FILTER (WHERE reservation.status = :confirmedStatus AND reservation."pickupAt" IS NOT NULL AND reservation."returnAt" IS NULL AND reservation."endAt" < :now)`,
        'overdueRentals',
      )
      .addSelect(
        `COUNT(reservation.id) FILTER (WHERE reservation.status NOT IN (:cancelledStatus, :noShowStatus) AND reservation."totalPrice" > COALESCE((SELECT SUM(CASE WHEN p.kind = 'RENTAL' THEN p.amount WHEN p.kind = 'REFUND' AND original.kind = 'RENTAL' THEN -p.amount ELSE 0 END) FROM payments p LEFT JOIN payments original ON original.id = p."originalPaymentId" WHERE p."reservationId" = reservation.id AND p.status = 'PAID' AND NOT EXISTS (SELECT 1 FROM payment_voids v WHERE v."refundPaymentId" = p.id)), 0))`,
        'unpaidReservations',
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
        now: new Date(),
      })
      .getRawOne<{
        totalReservations: string;
        activeReservations: string;
        todayPickups: string;
        todayReturns: string;
        overdueRentals: string;
        unpaidReservations: string;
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
      todayReturns: Number(row?.todayReturns ?? 0),
      overdueRentals: Number(row?.overdueRentals ?? 0),
      unpaidReservations: Number(row?.unpaidReservations ?? 0),
      bookedRevenue: Number(row?.bookedRevenue ?? 0),
      bookedRevenueByCurrency: revenues.map(({ currency, amount }) => ({
        currency: currency.trim(),
        amount: Number(amount),
      })),
    };
  }

  findOccupancy(vehicleIds: readonly string[], startAt: Date, endAt: Date): Promise<Reservation[]> {
    if (vehicleIds.length === 0) return Promise.resolve([]);
    const effectiveEnd = `CASE WHEN reservation."pickupAt" IS NOT NULL AND reservation."returnAt" IS NULL AND reservation."endAt" < :now THEN :endAt ELSE COALESCE(reservation."returnAt", reservation."endAt") END`;
    return this.repository
      .createQueryBuilder('reservation')
      .where('reservation.vehicleId IN (:...vehicleIds)', { vehicleIds })
      .andWhere('reservation.status IN (:...statuses)', {
        statuses: [ReservationStatus.CONFIRMED, ReservationStatus.COMPLETED],
      })
      .andWhere('LEAST(reservation.startAt, reservation.pickupAt) < :endAt', { endAt })
      .andWhere(`${effectiveEnd} > :startAt`, { startAt, now: new Date() })
      .orderBy('reservation.startAt', 'ASC')
      .getMany();
  }

  async save(reservation: Reservation): Promise<Reservation> {
    return this.repository.save(reservation);
  }
}
