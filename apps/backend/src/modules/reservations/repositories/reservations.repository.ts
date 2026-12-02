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
import { AdminReservationView } from '../domain/admin-reservation-view';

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
  readonly view?: AdminReservationView;
  readonly customerUserId?: string;
  /** Business-day bounds used by the "today" views. */
  readonly dayStart: Date;
  readonly dayEnd: Date;
  readonly now: Date;
}

export interface CustomerReservationSummary {
  readonly customerUserId: string;
  readonly reservationCount: number;
  readonly unpaidCount: number;
  readonly lastReservationAt: Date | null;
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
  readonly awaitingInspection: number;
  /** CZK-only metric kept for the existing dashboard contract. */
  readonly bookedRevenue: number;
  readonly bookedRevenueByCurrency: readonly RevenueByCurrency[];
}

const ACTIVE_STATUSES = [ReservationStatus.CONFIRMED] as const;

/** Net rental amount paid, defined once in PostgreSQL (migration UnifyPaymentMethodsAndBalances). */
const RENTAL_PAID_SQL = 'reservation_rental_paid(reservation.id)';
/** Rent is still owed: the booking can take place and its price exceeds what was paid. */
const UNPAID_SQL = `reservation.status NOT IN (:cancelledStatus, :noShowStatus) AND NOT (reservation.status = :confirmedStatus AND reservation."pickupAt" IS NULL AND reservation."endAt" <= NOW()) AND reservation."totalPrice" > ${RENTAL_PAID_SQL}`;
const AWAITING_INSPECTION_SQL =
  'reservation.status = :confirmedStatus AND reservation."afterHoursReturnReportedAt" IS NOT NULL AND reservation."returnAt" IS NULL';
const STATUS_PARAMETERS = {
  confirmedStatus: ReservationStatus.CONFIRMED,
  cancelledStatus: ReservationStatus.CANCELLED,
  noShowStatus: ReservationStatus.NO_SHOW,
} as const;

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
      bookedTotalPrice: input.totalPrice,
      status: ReservationStatus.CONFIRMED,
      pickupAt: null,
      pickupOdometerKm: null,
      returnAt: null,
      returnOdometerKm: null,
    });
    return repository.save(reservation);
  }

  async findById(id: string): Promise<Reservation | null> {
    const reservation = await this.repository.findOne({
      where: { id },
      relations: { vehicle: true },
    });
    if (reservation === null) return null;
    const [withBalance] = await this.withRentalPaid([reservation]);
    return withBalance ?? null;
  }

  /** One batched query per page attaches the paid amount every read model shows. */
  private async withRentalPaid(reservations: Reservation[]): Promise<Reservation[]> {
    if (reservations.length === 0) return reservations;
    const rows = await this.repository
      .createQueryBuilder('reservation')
      .select('reservation.id', 'id')
      .addSelect(`${RENTAL_PAID_SQL} * 100`, 'cents')
      .where('reservation.id IN (:...ids)', { ids: reservations.map(({ id }) => id) })
      .getRawMany<{ id: string; cents: string }>();
    const paidById = new Map(rows.map((row) => [row.id, Math.round(Number(row.cents))]));
    for (const reservation of reservations) {
      reservation.rentalPaidCents = paidById.get(reservation.id) ?? 0;
    }
    return reservations;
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
    return this.withRentalPaid(
      await this.customerQuery(customerUserId, view)
        .leftJoinAndSelect('reservation.vehicle', 'vehicle')
        .orderBy('reservation.startAt', view === 'upcoming' ? 'ASC' : 'DESC')
        .addOrderBy('reservation.id', 'DESC')
        .skip((page - 1) * limit)
        .take(limit + (includeTotal ? 0 : 1))
        .getMany(),
    );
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

  async findOverdueRentals(
    now: Date,
    page = DEFAULT_PAGE,
    limit = MAX_PAGE_LIMIT,
    includeTotal = true,
  ): Promise<Reservation[]> {
    const reservations = await this.repository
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
    return this.withRentalPaid(reservations);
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
    if (filter.customerUserId !== undefined) {
      query.andWhere('reservation.customerUserId = :customerUserId', {
        customerUserId: filter.customerUserId,
      });
    }
    if (filter.view !== undefined) this.applyAdminView(query, filter);
    return query;
  }

  private applyAdminView(
    query: SelectQueryBuilder<Reservation>,
    filter: AdminReservationsFilter,
  ): void {
    query.setParameters({
      ...STATUS_PARAMETERS,
      dayStart: filter.dayStart,
      dayEnd: filter.dayEnd,
      now: filter.now,
    });
    switch (filter.view) {
      case AdminReservationView.TODAY_PICKUPS:
        query.andWhere(
          'reservation.status = :confirmedStatus AND reservation.pickupAt IS NULL AND reservation.startAt >= :dayStart AND reservation.startAt < :dayEnd',
        );
        return;
      case AdminReservationView.TODAY_RETURNS:
        query.andWhere(
          'reservation.status = :confirmedStatus AND reservation.returnAt IS NULL AND reservation.endAt >= :dayStart AND reservation.endAt < :dayEnd',
        );
        return;
      case AdminReservationView.UNPAID:
        query.andWhere(UNPAID_SQL);
        return;
      case AdminReservationView.OVERDUE:
        query.andWhere(
          'reservation.status = :confirmedStatus AND reservation.pickupAt IS NOT NULL AND reservation.returnAt IS NULL AND reservation.endAt < :now',
        );
        return;
      case AdminReservationView.AWAITING_INSPECTION:
        query.andWhere(AWAITING_INSPECTION_SQL);
        return;
      case undefined:
        return;
    }
  }

  countForAdmin(filter: AdminReservationsFilter): Promise<number> {
    return this.buildAdminQuery(filter).getCount();
  }

  async findForAdmin(filter: AdminReservationsFilter): Promise<Reservation[]> {
    const order = filter.order ?? 'DESC';
    return this.withRentalPaid(
      await this.buildAdminQuery(filter)
        .orderBy('reservation.startAt', order)
        .addOrderBy('reservation.id', order)
        .skip((filter.page - 1) * filter.limit)
        .take(filter.limit + (filter.includeTotal === false ? 1 : 0))
        .getMany(),
    );
  }

  /** Per-customer counters for the customer directory, batched for one page of customers. */
  async summarizeCustomers(
    customerUserIds: readonly string[],
  ): Promise<CustomerReservationSummary[]> {
    if (customerUserIds.length === 0) return [];
    const rows = await this.repository
      .createQueryBuilder('reservation')
      .select('reservation.customerUserId', 'customerUserId')
      .addSelect('COUNT(reservation.id)', 'reservationCount')
      .addSelect(`COUNT(reservation.id) FILTER (WHERE ${UNPAID_SQL})`, 'unpaidCount')
      .addSelect('MAX(reservation.startAt)', 'lastReservationAt')
      .where('reservation.customerUserId IN (:...customerUserIds)', {
        customerUserIds: [...customerUserIds],
      })
      .setParameters(STATUS_PARAMETERS)
      .groupBy('reservation.customerUserId')
      .getRawMany<{
        customerUserId: string;
        reservationCount: string;
        unpaidCount: string;
        lastReservationAt: Date | null;
      }>();
    return rows.map((row) => ({
      customerUserId: row.customerUserId,
      reservationCount: Number(row.reservationCount),
      unpaidCount: Number(row.unpaidCount),
      lastReservationAt: row.lastReservationAt,
    }));
  }

  async findUpcomingReturns(now: Date): Promise<Reservation[]> {
    const reservations = await this.repository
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
    return this.withRentalPaid(reservations);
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
      .addSelect(`COUNT(reservation.id) FILTER (WHERE ${UNPAID_SQL})`, 'unpaidReservations')
      .addSelect(
        `COUNT(reservation.id) FILTER (WHERE ${AWAITING_INSPECTION_SQL})`,
        'awaitingInspection',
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
        awaitingInspection: string;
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
      awaitingInspection: Number(row?.awaitingInspection ?? 0),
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
