import { createHash } from 'node:crypto';
import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { QueryFailedError } from 'typeorm';

import { loadPage, type PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { NestRateLimiter } from '../../../common/security/nestjs-rate-limiter';
import { UserWriteRateLimiter } from '../../../common/security/user-write-rate-limiter';
import { getBusinessTimeZone, getLocalDayBounds } from '../../../common/time/time-zone';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { PublicVehicleListItemResponseDto } from '../../vehicles/dto/public-vehicle-list-item.dto';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { validateRentalWindow } from '../domain/rental-policy';
import type { ReservationQuote } from '../domain/reservation-quote';
import { AdminReservationResponseDto } from '../dto/admin-reservation-response.dto';
import { AdminReservationsQueryDto } from '../dto/admin-reservations-query.dto';
import { AvailabilityQueryDto } from '../dto/availability-query.dto';
import { CreateVehicleBlockDto } from '../dto/create-vehicle-block.dto';
import { DriverVerificationResponseDto } from '../dto/driver-verification-response.dto';
import { PickupReservationDto } from '../dto/pickup-reservation.dto';
import { ReservationResponseDto } from '../dto/reservation-response.dto';
import { ReservationsPageQueryDto } from '../dto/reservations-page-query.dto';
import { ReturnReservationDto } from '../dto/return-reservation.dto';
import { VehicleBlockResponseDto } from '../dto/vehicle-block-response.dto';
import { ReservationStatus, type Reservation } from '../entities/reservation.entity';
import {
  ReservationsRepository,
  type ReservationAdminStats,
} from '../repositories/reservations.repository';
import { RentalLifecycleService } from './rental-lifecycle.service';
import {
  ReservationChangeService,
  type ReservationChangeInput,
  type ReservationChangeQuote,
} from './reservation-change.service';
import { ReservationQuoteService } from './reservation-quote.service';
import { VehicleBlocksService } from './vehicle-blocks.service';

export type { ReservationChangeInput, ReservationChangeQuote };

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

const RESERVATION_OVERLAP_SQLSTATE = '23P01';
const IDEMPOTENCY_KEY_PATTERN = /^[!-~]{1,128}$/;

function reservationRequestHash(input: CreateReservationInput): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        input.vehicleId,
        input.pickupBranchId ?? null,
        input.returnBranchId ?? null,
        input.startAt.toISOString(),
        input.endAt.toISOString(),
        input.quoteFingerprint ?? null,
        input.quotedTotalPriceCents ?? null,
        input.quotedCurrency ?? null,
      ]),
    )
    .digest('hex');
}

function hasDatabaseErrorCode(error: unknown): error is { code: string } {
  return (
    typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
  );
}

@Injectable()
export class ReservationsService {
  private readonly writeLimiter: UserWriteRateLimiter;

  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly reservationsRepository: ReservationsRepository,
    private readonly vehiclesService: VehiclesService,
    private readonly quoteService: ReservationQuoteService,
    private readonly changeService: ReservationChangeService,
    private readonly lifecycleService: RentalLifecycleService,
    private readonly vehicleBlocksService: VehicleBlocksService,
    rateLimiter: NestRateLimiter,
    @Optional() private readonly config?: ConfigService,
    @Optional() private readonly auditService?: AuditService,
  ) {
    this.writeLimiter = new UserWriteRateLimiter(rateLimiter);
  }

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
      () => this.reservationsRepository.countByCustomerUserId(userId),
      query.page,
      query.limit,
      query.includeTotal,
    );
  }

  async findForAdminPage(
    query: AdminReservationsQueryDto,
  ): Promise<PaginatedResponseDto<ReservationResponseDto>> {
    const filter = {
      ...query,
      startFrom: query.startFrom === undefined ? undefined : new Date(query.startFrom),
      startTo: query.startTo === undefined ? undefined : new Date(query.startTo),
    };
    return loadPage(
      () => this.findForAdmin(query),
      () => this.reservationsRepository.countForAdmin(filter),
      query.page,
      query.limit,
      query.includeTotal,
    );
  }

  async findOverdueRentalsForAdminPage(
    page: number,
    limit: number,
  ): Promise<PaginatedResponseDto<ReservationResponseDto>> {
    const now = new Date();
    return loadPage(
      async () =>
        (await this.reservationsRepository.findOverdueRentals(now, page, limit)).map(
          ReservationResponseDto.fromEntity,
        ),
      () => this.reservationsRepository.countOverdueRentals(now),
      page,
      limit,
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

  quote(input: {
    readonly vehicleId: string;
    readonly startAt: Date;
    readonly endAt: Date;
    readonly pickupBranchId?: string;
    readonly returnBranchId?: string;
  }): Promise<ReservationQuote> {
    return this.quoteService.quote(input);
  }

  quoteChangeForCustomer(
    customerUserId: string,
    input: ReservationChangeInput,
  ): Promise<ReservationChangeQuote> {
    return this.changeService.quoteChangeForCustomer(customerUserId, input);
  }

  changeForCustomer(
    customerUserId: string,
    input: ReservationChangeInput & {
      readonly quoteFingerprint: string;
      readonly quotedTotalPriceCents: number;
      readonly quotedCurrency: string;
    },
    source: AuditSource = AuditSource.REST,
  ): Promise<ReservationResponseDto> {
    return this.changeService.changeForCustomer(customerUserId, input, source);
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

      return this.getRequiredById(reservationId);
    } catch (error: unknown) {
      if (
        error instanceof QueryFailedError &&
        hasDatabaseErrorCode(error.driverError) &&
        error.driverError.code === RESERVATION_OVERLAP_SQLSTATE
      ) {
        throw new ConflictException(
          'Rental dates or branches conflict with another reservation or maintenance',
        );
      }
      throw error;
    }
  }

  findActiveMaintenanceVehicleIds(vehicleIds: readonly string[]): Promise<Set<string>> {
    return this.vehicleBlocksService.findActiveMaintenanceVehicleIds(vehicleIds);
  }

  getVehicleBlockForServiceRecord(
    vehicleId: string,
    blockId: string,
  ): Promise<{ startAt: Date; endAt: Date }> {
    return this.vehicleBlocksService.getVehicleBlockForServiceRecord(vehicleId, blockId);
  }

  listVehicleBlocksForAdmin(vehicleId: string): Promise<VehicleBlockResponseDto[]> {
    return this.vehicleBlocksService.listVehicleBlocksForAdmin(vehicleId);
  }

  createVehicleBlockForAdmin(
    vehicleId: string,
    dto: CreateVehicleBlockDto,
    actorUserId?: string,
  ): Promise<VehicleBlockResponseDto> {
    return this.vehicleBlocksService.createVehicleBlockForAdmin(vehicleId, dto, actorUserId);
  }

  deleteVehicleBlockForAdmin(
    vehicleId: string,
    blockId: string,
    actorUserId?: string,
  ): Promise<void> {
    return this.vehicleBlocksService.deleteVehicleBlockForAdmin(vehicleId, blockId, actorUserId);
  }

  /**
   * Customer-facing lookup shared by REST/MCP. Never return a record unless
   * its immutable account owner matches the authenticated customer's user ID.
   */
  async getByCustomerId(id: string, customerUserId: string): Promise<ReservationResponseDto> {
    const reservation = await this.reservationsRepository.findById(id);
    if (reservation === null || reservation.customerUserId !== customerUserId) {
      throw new NotFoundException({
        message: 'Reservation not found.',
        code: 'RESERVATION_NOT_FOUND',
      });
    }
    return ReservationResponseDto.fromEntity(reservation);
  }

  /** Administrator lookup: no ownership filter, so it must stay behind RolesGuard. */
  async getForAdmin(id: string): Promise<AdminReservationResponseDto> {
    const reservation = await this.reservationsRepository.findById(id);
    if (reservation === null) {
      throw new NotFoundException({
        message: 'Reservation not found.',
        code: 'RESERVATION_NOT_FOUND',
      });
    }
    return AdminReservationResponseDto.fromReservation(reservation);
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
    );
    return reservations.map(ReservationResponseDto.fromEntity);
  }

  hasFutureConfirmedReservation(vehicleId: string): Promise<boolean> {
    return this.reservationsRepository.hasFutureConfirmedReservation(vehicleId, new Date());
  }

  async findForAdmin(query: AdminReservationsQueryDto): Promise<ReservationResponseDto[]> {
    const startFrom = query.startFrom === undefined ? undefined : new Date(query.startFrom);
    const startTo = query.startTo === undefined ? undefined : new Date(query.startTo);

    if (
      startFrom !== undefined &&
      startTo !== undefined &&
      startTo.getTime() < startFrom.getTime()
    ) {
      throw new BadRequestException({
        message: 'startTo must not be before startFrom',
        code: 'RESERVATION_FILTER_DATES_INVALID',
      });
    }

    const reservations = await this.reservationsRepository.findForAdmin({
      includeTotal: query.includeTotal,
      page: query.page,
      limit: query.limit,
      status: query.status,
      query: query.query,
      startFrom,
      startTo,
      order: query.order,
    });
    return reservations.map(ReservationResponseDto.fromEntity);
  }

  async findOverdueRentalsForAdmin(page = 1, limit = 100): Promise<ReservationResponseDto[]> {
    return (await this.reservationsRepository.findOverdueRentals(new Date(), page, limit)).map(
      ReservationResponseDto.fromEntity,
    );
  }

  getAdminStats(): Promise<ReservationAdminStats> {
    const timeZone = getBusinessTimeZone(this.config);
    const { start, end } = getLocalDayBounds(new Date(), timeZone);
    return this.reservationsRepository.getAdminStats(start, end);
  }

  async getDriverVerificationForAdmin(id: string): Promise<DriverVerificationResponseDto> {
    const reservation = await this.reservationsRepository.findById(id);
    if (reservation === null) {
      throw new NotFoundException({
        message: 'Reservation not found.',
        code: 'RESERVATION_NOT_FOUND',
      });
    }
    return { snapshot: reservation.driverVerificationSnapshot ?? null };
  }

  pickupForAdmin(
    id: string,
    dto: PickupReservationDto,
    actorUserId?: string,
  ): Promise<ReservationResponseDto> {
    return this.lifecycleService.pickupForAdmin(id, dto, actorUserId);
  }

  returnForAdmin(
    id: string,
    dto: ReturnReservationDto,
    actorUserId?: string,
  ): Promise<ReservationResponseDto> {
    return this.lifecycleService.returnForAdmin(id, dto, actorUserId);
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
      (!cancellationReason.trim() || cancellationReason.trim().length > 500)
    ) {
      throw new BadRequestException({
        message: 'Cancellation reason must contain 1–500 characters',
        code: 'RESERVATION_CANCELLATION_REASON_INVALID',
      });
    }

    await this.cancelReservation(id, customerUserId, cancellationReason, source);
    return this.getRequiredById(id);
  }

  markNoShowForAdmin(id: string, actorUserId?: string): Promise<ReservationResponseDto> {
    return this.lifecycleService.markNoShowForAdmin(id, actorUserId);
  }

  async getPaymentContext(id: string): Promise<{
    readonly id: string;
    readonly currency: string;
    readonly totalPrice: number;
    readonly canCollectPayment: boolean;
    readonly isCompleted: boolean;
    readonly customerUserId: string | null;
  }> {
    const reservation = this.txHost.isTransactionActive()
      ? await this.reservationsRepository.findByIdForUpdate(id)
      : await this.reservationsRepository.findById(id);
    if (reservation === null) {
      throw new NotFoundException({
        message: 'Reservation not found.',
        code: 'RESERVATION_NOT_FOUND',
      });
    }
    return {
      id: reservation.id,
      currency: reservation.currency,
      totalPrice: reservation.totalPrice,
      canCollectPayment:
        reservation.status !== ReservationStatus.CANCELLED &&
        reservation.status !== ReservationStatus.NO_SHOW,
      customerUserId: reservation.customerUserId,
      isCompleted: reservation.status === ReservationStatus.COMPLETED,
    };
  }

  private async getRequiredById(id: string): Promise<ReservationResponseDto> {
    const reservation = await this.reservationsRepository.findById(id);
    if (reservation === null) {
      throw new NotFoundException({
        message: 'Reservation not found.',
        code: 'RESERVATION_NOT_FOUND',
      });
    }
    return ReservationResponseDto.fromEntity(reservation);
  }

  private async loadCustomerReservationForUpdate(
    id: string,
    customerUserId: string,
  ): Promise<Reservation> {
    const reservation = await this.reservationsRepository.findByIdForUpdate(id);
    if (reservation === null || reservation.customerUserId !== customerUserId) {
      throw new NotFoundException({
        message: 'Reservation not found.',
        code: 'RESERVATION_NOT_FOUND',
      });
    }
    return reservation;
  }

  @Transactional()
  private async insertReservation(
    dto: CreateReservationInput,
    source: AuditSource,
  ): Promise<string> {
    if (dto.idempotencyKey !== undefined) {
      const priorReservationId = await this.reservationsRepository.claimIdempotencyKey(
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
    if (this.auditService !== undefined) {
      await this.auditService.record({
        actorUserId: dto.customerUserId,
        source,
        action: 'create_reservation',
        entityType: 'reservation',
        entityId: reservation.id,
        metadata: { vehicleId: quote.vehicleId },
      });
    }

    if (dto.idempotencyKey !== undefined) {
      await this.reservationsRepository.completeIdempotencyKey(
        dto.customerUserId,
        dto.idempotencyKey,
        reservation.id,
      );
    }
    return reservation.id;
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
    const reservation = await this.loadCustomerReservationForUpdate(id, customerUserId);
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
    if (this.auditService !== undefined) {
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
}
