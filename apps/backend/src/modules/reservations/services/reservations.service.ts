import { OccupancyEventDto } from '../dto/occupancy-event.dto';
import { Transactional } from '@nestjs-cls/transactional';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { isExclusionViolation } from '../../../common/database/postgres-errors';
import { loadPage, type PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { sha256Hex } from '../../../common/security/hash';
import { UserWriteRateLimiter } from '../../../common/security/user-write-rate-limiter';
import { getBusinessTimeZone, getLocalDayBounds } from '../../../common/time/time-zone';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { PublicVehicleListItemResponseDto } from '../../vehicles/dto/public-vehicle-list-item.dto';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { validateRentalWindow } from '../domain/rental-policy';
import {
  findCustomerReservationForUpdateOrThrow,
  findCustomerReservationOrThrow,
  findReservationDtoOrThrow,
  findReservationOrThrow,
  IDEMPOTENCY_KEY_PATTERN,
  MAX_CANCELLATION_REASON_LENGTH,
  reservationNotFoundException,
} from '../domain/reservation-helpers';
import type { ReservationQuote } from '../domain/reservation-quote';
import { AdminReservationResponseDto } from '../dto/admin-reservation-response.dto';
import { AdminReservationsQueryDto } from '../dto/admin-reservations-query.dto';
import { AvailabilityQueryDto } from '../dto/availability-query.dto';
import { DriverVerificationResponseDto } from '../dto/driver-verification-response.dto';
import { ReservationResponseDto } from '../dto/reservation-response.dto';
import { ReservationsPageQueryDto } from '../dto/reservations-page-query.dto';
import { ReservationStatus } from '../entities/reservation.entity';
import {
  ReservationsRepository,
  type AdminReservationsFilter,
  type ReservationAdminStats,
} from '../repositories/reservations.repository';
import { ReservationQuoteService } from './reservation-quote.service';

export { IDEMPOTENCY_KEY_PATTERN };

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
}

export interface ReservationPaymentContext {
  readonly id: string;
  readonly currency: string;
  readonly totalPrice: number;
  readonly canCollectPayment: boolean;
}

function reservationRequestHash(input: CreateReservationInput): string {
  return sha256Hex(
    JSON.stringify({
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

function parseAdminReservationsFilter(query: AdminReservationsQueryDto): AdminReservationsFilter {
  const startFrom = query.startFrom === undefined ? undefined : new Date(query.startFrom);
  const startTo = query.startTo === undefined ? undefined : new Date(query.startTo);

  if (startFrom !== undefined && startTo !== undefined && startTo.getTime() < startFrom.getTime()) {
    throw new BadRequestException({
      message: 'startTo must not be before startFrom',
      code: 'RESERVATION_FILTER_DATES_INVALID',
    });
  }

  return {
    includeTotal: query.includeTotal,
    page: query.page,
    limit: query.limit,
    status: query.status,
    query: query.query,
    startFrom,
    startTo,
    order: query.order,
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
  ) {}

  async findAvailableVehiclesPage(
    query: AvailabilityQueryDto,
  ): Promise<PaginatedResponseDto<PublicVehicleListItemResponseDto>> {
    return loadPage(
      () => this.findAvailableVehicles(query),
      () => this.vehiclesService.countAvailable(query, query.startAt, query.endAt),
      query.page,
      query.limit,
      query.includeTotal,
    );
  }

  async findByCustomerPage(
    userId: string,
    query: ReservationsPageQueryDto,
  ): Promise<PaginatedResponseDto<ReservationResponseDto>> {
    return loadPage(
      () => this.findByCustomerUserId(userId, query),
      () => this.reservationsRepository.countByCustomerUserId(userId, query.view),
      query.page,
      query.limit,
      query.includeTotal,
    );
  }

  async findForAdminPage(
    query: AdminReservationsQueryDto,
  ): Promise<PaginatedResponseDto<ReservationResponseDto>> {
    const filter = parseAdminReservationsFilter(query);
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
    validateRentalWindow(query.startAt, query.endAt, getBusinessTimeZone(this.config), new Date());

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
      },
      query.startAt,
      query.endAt,
    );
  }

  deleteExpiredIdempotencyKeys(cutoff: Date, limit: number): Promise<number> {
    return this.reservationsRepository.deleteExpiredIdempotencyKeys(cutoff, limit);
  }

  async create(
    dto: CreateReservationInput,
    source: AuditSource = AuditSource.REST,
  ): Promise<ReservationResponseDto> {
    await this.writeLimiter.assertAllowed(dto.customerUserId);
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

    await this.cancelReservation(id, customerUserId, cancellationReason, source);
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
      currency: reservation.currency,
      totalPrice: reservation.totalPrice,
      canCollectPayment:
        reservation.status !== ReservationStatus.CANCELLED &&
        reservation.status !== ReservationStatus.NO_SHOW,
    };
  }

  @Transactional()
  private async insertReservation(
    dto: CreateReservationInput,
    source: AuditSource,
  ): Promise<string> {
    if (dto.idempotencyKey !== undefined) {
      const priorReservationId = await this.claimIdempotencyKey(
        dto.customerUserId,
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
      actorUserId: dto.customerUserId,
      source,
      action: 'create_reservation',
      entityType: 'reservation',
      entityId: reservation.id,
      metadata: { vehicleId: quote.vehicleId },
    });

    if (dto.idempotencyKey !== undefined) {
      await this.reservationsRepository.completeIdempotencyKey(
        dto.customerUserId,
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
    id: string,
    customerUserId: string,
    cancellationReason: string | undefined,
    source: AuditSource,
  ): Promise<void> {
    const reservation = await findCustomerReservationForUpdateOrThrow(
      this.reservationsRepository,
      id,
      customerUserId,
    );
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
    if (reservation.startAt.getTime() <= Date.now()) {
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
      actorUserId: customerUserId,
      source,
      action: 'cancel_reservation',
      entityType: 'reservation',
      entityId: reservation.id,
      metadata: {
        vehicleId: reservation.vehicleId,
        cancellationReason: reservation.cancellationReason,
      },
    });
  }
}
