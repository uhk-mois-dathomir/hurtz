import { OccupancyEventDto } from '../dto/occupancy-event.dto';
import { Transactional } from '@nestjs-cls/transactional';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { isExclusionViolation } from '../../../common/database/postgres-errors';
import { loadPage, type PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { sha256Hex } from '../../../common/security/hash';
import { UserWriteRateLimiter } from '../../../common/security/user-write-rate-limiter';
import { getBusinessTimeZone, getLocalDayBounds } from '../../../common/time/time-zone';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { UserRole } from '../../auth/entities/user.entity';
import { AuthService } from '../../auth/services/auth.service';
import { PublicVehicleListItemResponseDto } from '../../vehicles/dto/public-vehicle-list-item.dto';
import {
  VehiclesService,
  type AvailabilityInterval,
} from '../../vehicles/services/vehicles.service';
import { validateRentalWindow } from '../domain/rental-policy';
import {
  findCustomerReservationForUpdateOrThrow,
  findCustomerReservationOrThrow,
  findReservationDtoOrThrow,
  findReservationForUpdateOrThrow,
  findReservationOrThrow,
  IDEMPOTENCY_KEY_PATTERN,
  MAX_CANCELLATION_REASON_LENGTH,
  reservationNotFoundException,
} from '../domain/reservation-helpers';
import type { ReservationQuote } from '../domain/reservation-quote';
import {
  calculateReservationBalance,
  isRentDue,
  type ReservationBalance,
} from '../domain/reservation-balance';
import { AdminReservationResponseDto } from '../dto/admin-reservation-response.dto';
import { AdminReservationsQueryDto } from '../dto/admin-reservations-query.dto';
import { AvailabilityQueryDto } from '../dto/availability-query.dto';
import { DriverVerificationResponseDto } from '../dto/driver-verification-response.dto';
import { CustomerReservationListItemDto } from '../dto/customer-reservation-list-item.dto';
import { ReservationResponseDto } from '../dto/reservation-response.dto';
import { ReservationsPageQueryDto } from '../dto/reservations-page-query.dto';
import { ReservationStatus, type Reservation } from '../entities/reservation.entity';
import {
  ReservationsRepository,
  type AdminReservationsFilter,
  type CustomerReservationSummary,
  type ReservationAdminStats,
} from '../repositories/reservations.repository';
import { ReservationQuoteService } from './reservation-quote.service';

export { IDEMPOTENCY_KEY_PATTERN };
export type { CustomerReservationSummary };

export interface CreateReservationInput {
  readonly pickupBranchId?: string;
  readonly returnBranchId?: string;
  readonly vehicleId: string;
  /** Server-calculated amount accepted by the user before AI approval. */
  readonly quotedTotalPriceCents?: number;
  readonly quotedCurrency?: string;
  readonly quoteFingerprint?: string;
  readonly idempotencyKey?: string;
  readonly customerUserId: string;
  readonly customerName: string;
  readonly customerEmail: string;
  readonly startAt: Date;
  readonly endAt: Date;
  /** Administrator booking on the customer's behalf; defaults to the customer. */
  readonly actorUserId?: string;
}

export type AdminCreateReservationInput = Omit<
  CreateReservationInput,
  'customerName' | 'customerEmail' | 'actorUserId'
>;

export interface ReservationPaymentContext {
  readonly id: string;
  readonly customerUserId: string | null;
  readonly status: ReservationStatus;
  readonly pickupAt: Date | null;
  readonly endAt: Date;
  readonly currency: string;
  readonly totalPrice: number;
  readonly bookedTotalPrice: number;
  readonly canCollectPayment: boolean;
}

function reservationRequestHash(input: CreateReservationInput): string {
  return sha256Hex(
    JSON.stringify({
      customerUserId: input.customerUserId,
      vehicleId: input.vehicleId,
      pickupBranchId: input.pickupBranchId ?? null,
      returnBranchId: input.returnBranchId ?? null,
      startAt: input.startAt.toISOString(),
      endAt: input.endAt.toISOString(),
      quoteFingerprint: input.quoteFingerprint ?? null,
      quotedTotalPriceCents: input.quotedTotalPriceCents ?? null,
      quotedCurrency: input.quotedCurrency ?? null,
    }),
  );
}

interface CancellationPolicy {
  readonly actorUserId: string;
  readonly source: AuditSource;
  readonly canCancelAfterStart: boolean;
}

function assertCancellationReason(cancellationReason: string | undefined): void {
  if (
    cancellationReason !== undefined &&
    (!cancellationReason.trim() ||
      cancellationReason.trim().length > MAX_CANCELLATION_REASON_LENGTH)
  ) {
    throw new BadRequestException({
      message: `Cancellation reason must contain 1–${MAX_CANCELLATION_REASON_LENGTH} characters`,
      code: 'RESERVATION_CANCELLATION_REASON_INVALID',
    });
  }
}

function parseAdminReservationsFilter(
  query: AdminReservationsQueryDto,
  timeZone: string,
  now: Date,
): AdminReservationsFilter {
  const startFrom = query.startFrom === undefined ? undefined : new Date(query.startFrom);
  const startTo = query.startTo === undefined ? undefined : new Date(query.startTo);

  if (startFrom !== undefined && startTo !== undefined && startTo.getTime() < startFrom.getTime()) {
    throw new BadRequestException({
      message: 'startTo must not be before startFrom',
      code: 'RESERVATION_FILTER_DATES_INVALID',
    });
  }

  const { start: dayStart, end: dayEnd } = getLocalDayBounds(now, timeZone);
  return {
    includeTotal: query.includeTotal,
    page: query.page,
    limit: query.limit,
    status: query.status,
    query: query.query,
    startFrom,
    startTo,
    order: query.order,
    view: query.view,
    customerUserId: query.customerUserId,
    dayStart,
    dayEnd,
    now,
  };
}

@Injectable()
export class ReservationsService {
  constructor(
    private readonly reservationsRepository: ReservationsRepository,
    private readonly vehiclesService: VehiclesService,
    private readonly quoteService: ReservationQuoteService,
    private readonly writeLimiter: UserWriteRateLimiter,
    private readonly config: ConfigService,
    private readonly auditService: AuditService,
    private readonly authService: AuthService,
  ) {}

  async findAvailableVehiclesPage(
    query: AvailabilityQueryDto,
  ): Promise<PaginatedResponseDto<PublicVehicleListItemResponseDto>> {
    const interval = this.toAvailabilityInterval(query);
    return loadPage(
      () => this.findAvailableVehicles(query),
      () => this.vehiclesService.countAvailable(query, interval),
      query.page,
      query.limit,
      query.includeTotal,
    );
  }

  async findByCustomerPage(
    userId: string,
    query: ReservationsPageQueryDto,
  ): Promise<PaginatedResponseDto<CustomerReservationListItemDto>> {
    return loadPage(
      () => this.findCustomerListItems(userId, query),
      () => this.reservationsRepository.countByCustomerUserId(userId, query.view),
      query.page,
      query.limit,
      query.includeTotal,
    );
  }

  async findForAdminPage(
    query: AdminReservationsQueryDto,
  ): Promise<PaginatedResponseDto<ReservationResponseDto>> {
    const filter = parseAdminReservationsFilter(
      query,
      getBusinessTimeZone(this.config),
      new Date(),
    );
    return loadPage(
      async () =>
        (await this.reservationsRepository.findForAdmin(filter)).map(
          ReservationResponseDto.fromEntity,
        ),
      () => this.reservationsRepository.countForAdmin(filter),
      query.page,
      query.limit,
      query.includeTotal,
    );
  }

  async findOverdueRentalsForAdminPage(
    page: number,
    limit: number,
    includeTotal = true,
  ): Promise<PaginatedResponseDto<ReservationResponseDto>> {
    const now = new Date();
    return loadPage(
      async () =>
        (await this.reservationsRepository.findOverdueRentals(now, page, limit, includeTotal)).map(
          ReservationResponseDto.fromEntity,
        ),
      () => this.reservationsRepository.countOverdueRentals(now),
      page,
      limit,
      includeTotal,
    );
  }

  async findAvailableVehicles(
    query: AvailabilityQueryDto,
  ): Promise<PublicVehicleListItemResponseDto[]> {
    return this.vehiclesService.searchAvailable(
      {
        includeTotal: query.includeTotal,
        page: query.page,
        limit: query.limit,
        query: query.query,
        category: query.category,
        transmission: query.transmission,
        fuelType: query.fuelType,
        seats: query.seats,
        maxDailyRate: query.maxDailyRate,
        branch: query.branch,
        sort: query.sort,
      },
      this.toAvailabilityInterval(query),
    );
  }

  /** Validates the window and prices it with the same day count the booking will charge. */
  private toAvailabilityInterval(query: AvailabilityQueryDto): AvailabilityInterval {
    const rentalDays = validateRentalWindow(
      query.startAt,
      query.endAt,
      getBusinessTimeZone(this.config),
      new Date(),
    );
    return {
      startAt: query.startAt,
      endAt: query.endAt,
      maxTotalPrice:
        query.maxTotalPrice === undefined ? undefined : { amount: query.maxTotalPrice, rentalDays },
    };
  }

  deleteExpiredIdempotencyKeys(cutoff: Date, limit: number): Promise<number> {
    return this.reservationsRepository.deleteExpiredIdempotencyKeys(cutoff, limit);
  }

  /**
   * Phone or walk-in booking by the rental office. It runs through exactly the
   * same quote, availability and pricing rules as a customer booking.
   */
  async createForAdmin(
    input: AdminCreateReservationInput,
    actorUserId: string,
    source: AuditSource = AuditSource.REST,
  ): Promise<ReservationResponseDto> {
    const customer = await this.authService.findActiveUser(input.customerUserId);
    if (customer === null || customer.role !== UserRole.CUSTOMER) {
      throw new NotFoundException({ message: 'Customer not found', code: 'CUSTOMER_NOT_FOUND' });
    }
    return this.create(
      {
        ...input,
        customerName: customer.fullName,
        customerEmail: customer.email,
        actorUserId,
      },
      source,
    );
  }

  async create(
    dto: CreateReservationInput,
    source: AuditSource = AuditSource.REST,
  ): Promise<ReservationResponseDto> {
    await this.writeLimiter.assertAllowed(dto.actorUserId ?? dto.customerUserId);
    if (dto.idempotencyKey !== undefined && !IDEMPOTENCY_KEY_PATTERN.test(dto.idempotencyKey)) {
      throw new BadRequestException(
        'Idempotency-Key must be 1-128 printable ASCII characters without whitespace',
      );
    }
    try {
      const reservationId = await this.insertReservation(dto, source);

      return findReservationDtoOrThrow(this.reservationsRepository, reservationId);
    } catch (error: unknown) {
      if (isExclusionViolation(error)) {
        throw new ConflictException(
          'Rental dates or branches conflict with another reservation or maintenance',
        );
      }
      throw error;
    }
  }

  /**
   * Customer-facing lookup shared by REST/MCP. Never return a record unless
   * its immutable account owner matches the authenticated customer's user ID.
   */
  async getByCustomerId(id: string, customerUserId: string): Promise<ReservationResponseDto> {
    const reservation = await findCustomerReservationOrThrow(
      this.reservationsRepository,
      id,
      customerUserId,
    );
    return ReservationResponseDto.fromEntity(reservation);
  }

  /** Administrator lookup: no ownership filter, so it must stay behind RolesGuard. */
  async getForAdmin(id: string): Promise<AdminReservationResponseDto> {
    const reservation = await findReservationOrThrow(this.reservationsRepository, id);
    return AdminReservationResponseDto.fromEntity(reservation);
  }

  private async findCustomerListItems(
    userId: string,
    query: ReservationsPageQueryDto,
  ): Promise<CustomerReservationListItemDto[]> {
    const reservations = await this.findByCustomerUserId(userId, query);
    const thumbnails = await this.vehiclesService.findThumbnails(
      reservations.map((reservation) => reservation.vehicle.id),
    );
    return reservations.map((reservation) => ({
      ...reservation,
      vehicleThumbnail: thumbnails.get(reservation.vehicle.id) ?? null,
    }));
  }

  async findByCustomerUserId(
    customerUserId: string,
    query: ReservationsPageQueryDto = new ReservationsPageQueryDto(),
  ): Promise<ReservationResponseDto[]> {
    const reservations = await this.reservationsRepository.findByCustomerUserId(
      customerUserId,
      query.page,
      query.limit,
      query.includeTotal,
      query.view,
    );
    return reservations.map(ReservationResponseDto.fromEntity);
  }

  hasFutureConfirmedReservation(vehicleId: string): Promise<boolean> {
    return this.reservationsRepository.hasFutureConfirmedReservation(vehicleId, new Date());
  }

  async getOccupancy(
    vehicleIds: readonly string[],
    startAt: Date,
    endAt: Date,
  ): Promise<OccupancyEventDto[]> {
    const now = new Date();
    return (await this.reservationsRepository.findOccupancy(vehicleIds, startAt, endAt)).map(
      (reservation) => ({
        id: reservation.id,
        vehicleId: reservation.vehicleId,
        kind: reservation.pickupAt === null ? 'RESERVATION' : 'RENTAL',
        label: reservation.reservationNumber,
        startAt:
          reservation.pickupAt !== null && reservation.pickupAt < reservation.startAt
            ? reservation.pickupAt
            : reservation.startAt,
        endAt:
          reservation.returnAt ??
          (reservation.pickupAt !== null && reservation.endAt < now ? endAt : reservation.endAt),
        reservationId: reservation.id,
      }),
    );
  }

  async getUpcomingReturns(): Promise<ReservationResponseDto[]> {
    return (await this.reservationsRepository.findUpcomingReturns(new Date())).map(
      ReservationResponseDto.fromEntity,
    );
  }

  summarizeCustomers(customerUserIds: readonly string[]): Promise<CustomerReservationSummary[]> {
    return this.reservationsRepository.summarizeCustomers(customerUserIds);
  }

  getAdminStats(): Promise<ReservationAdminStats> {
    const timeZone = getBusinessTimeZone(this.config);
    const { start, end } = getLocalDayBounds(new Date(), timeZone);
    return this.reservationsRepository.getAdminStats(start, end);
  }

  async getDriverVerificationForAdmin(id: string): Promise<DriverVerificationResponseDto> {
    const reservation = await findReservationOrThrow(this.reservationsRepository, id);
    return DriverVerificationResponseDto.fromEntity(reservation);
  }

  async cancel(
    id: string,
    customerUserId: string,
    cancellationReason?: string,
    source: AuditSource = AuditSource.REST,
  ): Promise<ReservationResponseDto> {
    await this.writeLimiter.assertAllowed(customerUserId);
    assertCancellationReason(cancellationReason);
    await this.cancelReservation(
      () =>
        findCustomerReservationForUpdateOrThrow(this.reservationsRepository, id, customerUserId),
      { actorUserId: customerUserId, source, canCancelAfterStart: false },
      cancellationReason,
    );
    return findReservationDtoOrThrow(this.reservationsRepository, id);
  }

  /**
   * The rental office may also release a booking whose pick-up time has passed
   * but which was never collected, e.g. after the customer called in.
   */
  async cancelForAdmin(
    id: string,
    actorUserId: string,
    cancellationReason?: string,
    source: AuditSource = AuditSource.REST,
  ): Promise<ReservationResponseDto> {
    assertCancellationReason(cancellationReason);
    await this.cancelReservation(
      () => findReservationForUpdateOrThrow(this.reservationsRepository, id),
      { actorUserId, source, canCancelAfterStart: true },
      cancellationReason,
    );
    return findReservationDtoOrThrow(this.reservationsRepository, id);
  }

  /** Inside a transaction the reservation row is locked so payment writes serialize per booking. */
  async getPaymentContext(id: string): Promise<ReservationPaymentContext> {
    const reservation = await this.reservationsRepository.findByIdForPayment(id);
    if (reservation === null) {
      throw reservationNotFoundException();
    }
    return {
      id: reservation.id,
      customerUserId: reservation.customerUserId,
      status: reservation.status,
      pickupAt: reservation.pickupAt,
      endAt: reservation.endAt,
      currency: reservation.currency,
      totalPrice: reservation.totalPrice,
      bookedTotalPrice: reservation.bookedTotalPrice,
      canCollectPayment: isRentDue(reservation),
    };
  }

  /** Same context, but a customer only ever sees their own booking. */
  async getPaymentContextForCustomer(
    id: string,
    customerUserId: string,
  ): Promise<ReservationPaymentContext> {
    const context = await this.getPaymentContext(id);
    if (context.customerUserId !== customerUserId) throw reservationNotFoundException();
    return context;
  }

  /** The reservation module decides how much rent is owed; the payment ledger supplies what was paid. */
  calculateBalance(context: ReservationPaymentContext, paidCents: number): ReservationBalance {
    return calculateReservationBalance({
      status: context.status,
      pickupAt: context.pickupAt,
      endAt: context.endAt,
      totalPrice: context.totalPrice,
      paidCents,
    });
  }

  @Transactional()
  private async insertReservation(
    dto: CreateReservationInput,
    source: AuditSource,
  ): Promise<string> {
    const actorUserId = dto.actorUserId ?? dto.customerUserId;
    if (dto.idempotencyKey !== undefined) {
      const priorReservationId = await this.claimIdempotencyKey(
        actorUserId,
        dto.idempotencyKey,
        reservationRequestHash(dto),
      );
      if (priorReservationId !== null) return priorReservationId;
    }
    const rentalDays = validateRentalWindow(
      dto.startAt,
      dto.endAt,
      getBusinessTimeZone(this.config),
      new Date(),
    );
    const quote = await this.quoteService.prepareQuote({
      vehicleId: dto.vehicleId,
      startAt: dto.startAt,
      endAt: dto.endAt,
      rentalDays,
      pickupBranchId: dto.pickupBranchId,
      returnBranchId: dto.returnBranchId,
      lockStrategy: 'lock',
    });
    this.assertApprovedQuoteMatches(dto, quote);

    const reservation = await this.reservationsRepository.create({
      vehicleId: quote.vehicleId,
      pickupBranchId: quote.pickupBranchId,
      returnBranchId: quote.returnBranchId,
      pickupBranchNameSnapshot: quote.pickupBranchName,
      returnBranchNameSnapshot: quote.returnBranchName,
      vehicleSnapshot: quote.vehicleSnapshot,
      customerUserId: dto.customerUserId,
      customerName: dto.customerName.trim(),
      customerEmail: dto.customerEmail.trim().toLowerCase(),
      startAt: dto.startAt,
      endAt: dto.endAt,
      dailyRateSnapshot: quote.dailyRate,
      rentalDays: quote.rentalDays,
      currency: quote.currency,
      totalPrice: quote.totalPrice,
    });
    // Audit all entry points inside the reservation transaction.
    await this.auditService.record({
      actorUserId,
      source,
      action: 'create_reservation',
      entityType: 'reservation',
      entityId: reservation.id,
      metadata: { vehicleId: quote.vehicleId, customerUserId: dto.customerUserId },
    });

    if (dto.idempotencyKey !== undefined) {
      await this.reservationsRepository.completeIdempotencyKey(
        actorUserId,
        dto.idempotencyKey,
        reservation.id,
      );
    }
    return reservation.id;
  }

  private async claimIdempotencyKey(
    userId: string,
    key: string,
    requestHash: string,
  ): Promise<string | null> {
    const claim = await this.reservationsRepository.claimIdempotencyKey(userId, key, requestHash);
    if (claim.requestHash !== requestHash) {
      throw new ConflictException(
        'Idempotency-Key was already used with different reservation details',
      );
    }
    return claim.reservationId;
  }

  private assertApprovedQuoteMatches(dto: CreateReservationInput, quote: ReservationQuote): void {
    if (
      dto.quotedTotalPriceCents !== undefined &&
      (dto.quotedTotalPriceCents !== quote.totalPriceCents || dto.quotedCurrency !== quote.currency)
    ) {
      throw new ConflictException(
        'The rental price has changed since approval was requested. Please review a new quote.',
      );
    }

    if (dto.quoteFingerprint !== undefined && dto.quoteFingerprint !== quote.fingerprint) {
      throw new ConflictException(
        'The vehicle or rental quote has changed. Please review a new quote.',
      );
    }
  }

  @Transactional()
  private async cancelReservation(
    loadForUpdate: () => Promise<Reservation>,
    policy: CancellationPolicy,
    cancellationReason: string | undefined,
  ): Promise<void> {
    const reservation = await loadForUpdate();
    if (reservation.status === ReservationStatus.CANCELLED) return;
    if (reservation.status !== ReservationStatus.CONFIRMED) {
      throw new ConflictException({
        message: 'Closed reservation cannot be cancelled',
        code: 'RESERVATION_CANCELLATION_CLOSED',
      });
    }
    if (reservation.pickupAt !== null) {
      throw new ConflictException({
        message: 'Picked-up reservation cannot be cancelled',
        code: 'RESERVATION_CANCELLATION_PICKED_UP',
      });
    }
    if (!policy.canCancelAfterStart && reservation.startAt.getTime() <= Date.now()) {
      throw new ConflictException({
        message: 'Reservation can no longer be cancelled after pick-up time',
        code: 'RESERVATION_CANCELLATION_TOO_LATE',
      });
    }
    await this.quoteService.assertCanRemoveFromItinerary(reservation);
    reservation.status = ReservationStatus.CANCELLED;
    reservation.cancelledAt = new Date();
    reservation.cancellationReason = cancellationReason?.trim() ?? null;
    await this.reservationsRepository.save(reservation);
    await this.auditService.record({
      actorUserId: policy.actorUserId,
      source: policy.source,
      action: 'cancel_reservation',
      entityType: 'reservation',
      entityId: reservation.id,
      metadata: {
        vehicleId: reservation.vehicleId,
        customerUserId: reservation.customerUserId,
        cancellationReason: reservation.cancellationReason,
      },
    });
  }
}
