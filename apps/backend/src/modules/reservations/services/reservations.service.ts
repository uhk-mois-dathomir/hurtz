import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { NestRateLimiter } from '../../../common/security/nestjs-rate-limiter';
import { UserWriteRateLimiter } from '../../../common/security/user-write-rate-limiter';
import { DriverVerificationResponseDto } from '../dto/driver-verification-response.dto';
import { CustomersService } from '../../customers/services/customers.service';
import { loadPage, type PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { createHash } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { QueryFailedError } from 'typeorm';

import { getBusinessTimeZone, getLocalDayBounds } from '../../../common/time/time-zone';
import { amountToCents, centsToMoney } from '../../../common/validation/money';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { validateRentalWindow, MAX_TOTAL_PRICE_CENTS } from '../domain/rental-policy';
import { createReservationQuoteFingerprint } from '../domain/reservation-quote-fingerprint';
import type { ReservationQuote } from '../domain/reservation-quote';
import { BranchesService } from '../../branches/services/branches.service';
import type { BranchResponseDto } from '../../branches/dto/branch-response.dto';
import { PublicVehicleListItemResponseDto } from '../../vehicles/dto/public-vehicle-list-item.dto';
import { PublicVehicleResponseDto } from '../../vehicles/dto/public-vehicle-response.dto';
import { isVehicleBookable } from '../../vehicles/entities/vehicle.entity';
import {
  VehiclesService,
  type ReservationVehicleSnapshot,
} from '../../vehicles/services/vehicles.service';
import { AdminReservationsQueryDto } from '../dto/admin-reservations-query.dto';
import { ReservationsPageQueryDto } from '../dto/reservations-page-query.dto';
import { AvailabilityQueryDto } from '../dto/availability-query.dto';
import { PickupReservationDto } from '../dto/pickup-reservation.dto';
import { AdminReservationResponseDto } from '../dto/admin-reservation-response.dto';
import { ReservationResponseDto } from '../dto/reservation-response.dto';
import { CreateVehicleBlockDto } from '../dto/create-vehicle-block.dto';
import { VehicleBlockResponseDto } from '../dto/vehicle-block-response.dto';
import { ReturnReservationDto } from '../dto/return-reservation.dto';
import { ReservationStatus, type Reservation } from '../entities/reservation.entity';
import { VehicleBlocksRepository } from '../repositories/vehicle-blocks.repository';
import {
  ReservationsRepository,
  type ReservationAdminStats,
} from '../repositories/reservations.repository';

export interface ReservationChangeInput {
  readonly reservationId: string;
  readonly startAt: Date;
  readonly endAt: Date;
}

export interface ReservationChangeQuote extends ReservationQuote {
  readonly reservationId: string;
  readonly previousStartAt: Date;
  readonly previousEndAt: Date;
  readonly previousTotalPrice: number;
  readonly priceDifference: number;
}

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

type VehicleLockStrategy = 'lock' | 'read';

interface PrepareQuoteInput {
  readonly vehicleId: string;
  readonly startAt: Date;
  readonly endAt: Date;
  readonly rentalDays: number;
  readonly pickupBranchId?: string;
  readonly returnBranchId?: string;
  readonly lockStrategy: VehicleLockStrategy;
}

const RESERVATION_OVERLAP_SQLSTATE = '23P01';
const MAX_EARLY_PICKUP_HOURS = 12;
const MAX_EARLY_PICKUP_MS = MAX_EARLY_PICKUP_HOURS * 60 * 60 * 1000;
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
    private readonly branchesService: BranchesService,
    private readonly vehicleBlocksRepository: VehicleBlocksRepository,
    private readonly customers: CustomersService,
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

  async quote(input: {
    readonly vehicleId: string;
    readonly startAt: Date;
    readonly endAt: Date;
    readonly pickupBranchId?: string;
    readonly returnBranchId?: string;
  }): Promise<ReservationQuote> {
    const rentalDays = validateRentalWindow(
      input.startAt,
      input.endAt,
      getBusinessTimeZone(this.config),
      new Date(),
    );
    // A quote is advisory. Booking revalidates these rules under the vehicle lock.
    return this.txHost.withTransaction({ isolationLevel: 'REPEATABLE READ' }, () =>
      this.prepareQuote({
        vehicleId: input.vehicleId,
        startAt: input.startAt,
        endAt: input.endAt,
        rentalDays,
        pickupBranchId: input.pickupBranchId,
        returnBranchId: input.returnBranchId,
        lockStrategy: 'read',
      }),
    );
  }

  async quoteChangeForCustomer(
    customerUserId: string,
    input: ReservationChangeInput,
  ): Promise<ReservationChangeQuote> {
    return this.txHost.withTransaction(
      async () => (await this.prepareChange(customerUserId, input)).quote,
    );
  }

  async changeForCustomer(
    customerUserId: string,
    input: ReservationChangeInput & {
      readonly quoteFingerprint: string;
      readonly quotedTotalPriceCents: number;
      readonly quotedCurrency: string;
    },
    source: AuditSource = AuditSource.REST,
  ): Promise<ReservationResponseDto> {
    await this.writeLimiter.assertAllowed(customerUserId);
    try {
      return await this.applyCustomerChange(customerUserId, input, source);
    } catch (error: unknown) {
      if (
        error instanceof QueryFailedError &&
        hasDatabaseErrorCode(error.driverError) &&
        error.driverError.code === RESERVATION_OVERLAP_SQLSTATE
      ) {
        throw new ConflictException({
          message: 'Changed dates conflict with a reservation or maintenance',
          code: 'RESERVATION_DATE_CONFLICT',
        });
      }
      throw error;
    }
  }

  private async prepareChange(
    customerUserId: string,
    input: ReservationChangeInput,
  ): Promise<{ reservation: Reservation; quote: ReservationChangeQuote }> {
    // Same reservation -> vehicle lock order as pickup/return/cancellation.
    const reservation = await this.loadCustomerReservationForUpdate(
      input.reservationId,
      customerUserId,
    );
    const now = new Date();
    const isPickedUp = this.assertReservationChangeable(reservation, input, now);
    const rentalDays = validateRentalWindow(
      input.startAt,
      input.endAt,
      getBusinessTimeZone(this.config),
      isPickedUp ? new Date(reservation.startAt.getTime() - 1) : now,
    );
    const vehicle = await this.vehiclesService.getReservationVehicleForUpdate(
      reservation.vehicleId,
    );
    await this.assertChangeAvailability(vehicle, reservation, input);
    await this.assertChangeItinerary(vehicle, reservation, input, isPickedUp, now);
    // Preserve the agreed daily rate when dates are changed.
    const totalPriceCents = this.calculateReservationPriceCents(
      reservation.dailyRateSnapshot,
      rentalDays,
    );
    const quote = this.buildChangeQuote(reservation, vehicle, input, rentalDays, totalPriceCents);
    return { reservation, quote };
  }

  private assertReservationChangeable(
    reservation: Reservation,
    input: ReservationChangeInput,
    now: Date,
  ): boolean {
    if (
      reservation.status !== ReservationStatus.CONFIRMED ||
      reservation.returnAt !== null ||
      now >= reservation.endAt ||
      (reservation.pickupAt === null && now >= reservation.startAt)
    ) {
      throw new ConflictException({
        message: 'Only future reservations or active rentals can be changed.',
        code: 'RESERVATION_CHANGE_NOT_ALLOWED',
      });
    }
    const isPickedUp = reservation.pickupAt !== null;
    if (
      isPickedUp &&
      (input.startAt.getTime() !== reservation.startAt.getTime() ||
        input.endAt <= reservation.endAt)
    ) {
      throw new ConflictException({
        message: 'After pickup, only the rental end time can be extended.',
        code: 'RESERVATION_ONLY_EXTENSION_ALLOWED',
      });
    }
    if (
      input.startAt.getTime() === reservation.startAt.getTime() &&
      input.endAt.getTime() === reservation.endAt.getTime()
    ) {
      throw new BadRequestException({
        message: 'Provide a different rental period',
        code: 'RESERVATION_DATES_UNCHANGED',
      });
    }
    return isPickedUp;
  }

  private async assertChangeAvailability(
    vehicle: ReservationVehicleSnapshot,
    reservation: Reservation,
    input: ReservationChangeInput,
  ): Promise<void> {
    if (!isVehicleBookable(vehicle)) {
      throw new ConflictException({
        message: 'Vehicle is not available',
        code: 'RESERVATION_VEHICLE_UNAVAILABLE',
      });
    }
    if (
      (await this.reservationsRepository.hasOverlap(
        vehicle.id,
        input.startAt,
        input.endAt,
        reservation.id,
      )) ||
      (await this.vehicleBlocksRepository.hasOverlap(vehicle.id, input.startAt, input.endAt))
    ) {
      throw new ConflictException({
        message: 'Changed dates conflict with a reservation or maintenance',
        code: 'RESERVATION_DATE_CONFLICT',
      });
    }
  }

  private async assertChangeItinerary(
    vehicle: ReservationVehicleSnapshot,
    reservation: Reservation,
    input: ReservationChangeInput,
    isPickedUp: boolean,
    now: Date,
  ): Promise<void> {
    if (!isPickedUp) {
      if (await this.reservationsRepository.hasOverdueOpenRental(vehicle.id, now)) {
        throw new ConflictException({
          message: 'This vehicle has an overdue rental that must be returned first.',
          code: 'RESERVATION_PREVIOUS_RENTAL_OVERDUE',
        });
      }
      if (input.startAt.getTime() !== reservation.startAt.getTime()) {
        await this.assertCanRemoveFromItinerary(reservation);
      }
      const pickupBranchId =
        (await this.reservationsRepository.findPreviousReturnBranch(
          vehicle.id,
          input.startAt,
          reservation.id,
        )) ?? vehicle.branchId;
      if (pickupBranchId !== reservation.pickupBranchId) {
        throw new ConflictException({
          message: 'Changed dates do not preserve the planned pickup branch',
          code: 'RESERVATION_PICKUP_BRANCH_CHANGED',
        });
      }
      this.branchesService.assertOpenAt(
        await this.branchesService.getActiveById(reservation.pickupBranchId),
        input.startAt,
      );
    }
    this.branchesService.assertReturnAllowedAt(
      await this.branchesService.getActiveById(reservation.returnBranchId),
      input.endAt,
    );
    if (
      await this.reservationsRepository.hasBranchConflict(
        vehicle.id,
        input.startAt,
        input.endAt,
        reservation.pickupBranchId,
        reservation.returnBranchId,
        reservation.id,
      )
    ) {
      throw new ConflictException({
        message: 'Changed dates conflict with the vehicle branch itinerary',
        code: 'RESERVATION_BRANCH_ITINERARY_CONFLICT',
      });
    }
  }

  private buildChangeQuote(
    reservation: Reservation,
    vehicle: ReservationVehicleSnapshot,
    input: ReservationChangeInput,
    rentalDays: number,
    totalPriceCents: number,
  ): ReservationChangeQuote {
    const terms: Omit<ReservationQuote, 'fingerprint'> = {
      vehicleId: reservation.vehicleId,
      pickupBranchId: reservation.pickupBranchId,
      returnBranchId: reservation.returnBranchId,
      pickupBranchName: reservation.pickupBranchNameSnapshot,
      returnBranchName: reservation.returnBranchNameSnapshot,
      vehicleSnapshot: reservation.vehicleSnapshot ?? PublicVehicleResponseDto.fromEntity(vehicle),
      startAt: input.startAt,
      endAt: input.endAt,
      dailyRate: reservation.dailyRateSnapshot,
      rentalDays,
      currency: reservation.currency,
      totalPriceCents,
      totalPrice: centsToMoney(totalPriceCents),
    };
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          reservation.id,
          reservation.startAt.toISOString(),
          reservation.endAt.toISOString(),
          reservation.totalPrice,
          reservation.pickupAt?.toISOString() ?? null,
          createReservationQuoteFingerprint(terms),
        ]),
      )
      .digest('hex');
    return {
      ...terms,
      fingerprint,
      reservationId: reservation.id,
      previousStartAt: reservation.startAt,
      previousEndAt: reservation.endAt,
      previousTotalPrice: reservation.totalPrice,
      priceDifference: centsToMoney(totalPriceCents - amountToCents(reservation.totalPrice)),
    };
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
    return this.vehicleBlocksRepository.findActiveVehicleIds(vehicleIds, new Date());
  }

  async getVehicleBlockForServiceRecord(
    vehicleId: string,
    blockId: string,
  ): Promise<{ startAt: Date; endAt: Date }> {
    const block = await this.vehicleBlocksRepository.findById(blockId, vehicleId);
    if (block === null)
      throw new NotFoundException({
        message: 'Maintenance block not found for this vehicle',
        code: 'MAINTENANCE_BLOCK_NOT_FOUND',
      });
    return { startAt: block.startAt, endAt: block.endAt };
  }

  async listVehicleBlocksForAdmin(vehicleId: string): Promise<VehicleBlockResponseDto[]> {
    await this.vehiclesService.getFleetVehicleById(vehicleId);
    return (await this.vehicleBlocksRepository.listByVehicle(vehicleId)).map(
      VehicleBlockResponseDto.fromEntity,
    );
  }

  async createVehicleBlockForAdmin(
    vehicleId: string,
    dto: CreateVehicleBlockDto,
    actorUserId?: string,
  ): Promise<VehicleBlockResponseDto> {
    this.assertValidInterval(dto.startAt, dto.endAt);
    if (dto.startAt.getTime() <= Date.now()) {
      throw new BadRequestException({
        message: 'Maintenance start must be in the future',
        code: 'MAINTENANCE_START_IN_PAST',
      });
    }
    if (dto.reason.trim() === '') {
      throw new BadRequestException({
        message: 'Maintenance reason is required',
        code: 'MAINTENANCE_REASON_REQUIRED',
      });
    }

    try {
      return await this.insertVehicleBlock(vehicleId, dto, actorUserId);
    } catch (error: unknown) {
      if (
        error instanceof QueryFailedError &&
        hasDatabaseErrorCode(error.driverError) &&
        error.driverError.code === RESERVATION_OVERLAP_SQLSTATE
      ) {
        throw new ConflictException({
          message: 'Planned maintenance overlaps another block',
          code: 'MAINTENANCE_BLOCK_OVERLAP',
        });
      }
      throw error;
    }
  }

  @Transactional()
  async deleteVehicleBlockForAdmin(
    vehicleId: string,
    blockId: string,
    actorUserId?: string,
  ): Promise<void> {
    await this.vehiclesService.getReservationVehicleForUpdate(vehicleId);
    const deletedBlock = await this.vehicleBlocksRepository.delete(blockId, vehicleId);
    if (deletedBlock === null) {
      throw new NotFoundException({
        message: 'Maintenance block not found',
        code: 'MAINTENANCE_BLOCK_NOT_FOUND',
      });
    }
    await this.recordAdminAudit(
      actorUserId,
      'delete_vehicle_maintenance',
      'vehicle_block',
      blockId,
      {
        vehicleId,
        reason: deletedBlock.reason,
        startAt: deletedBlock.startAt.toISOString(),
        endAt: deletedBlock.endAt.toISOString(),
      },
    );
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
    if (reservation === null)
      throw new NotFoundException({
        message: 'Reservation not found.',
        code: 'RESERVATION_NOT_FOUND',
      });
    return { snapshot: reservation.driverVerificationSnapshot ?? null };
  }

  @Transactional()
  async pickupForAdmin(
    id: string,
    dto: PickupReservationDto,
    actorUserId?: string,
  ): Promise<ReservationResponseDto> {
    const reservation = await this.loadReservationForUpdate(id);
    const now = new Date();
    await this.assertPickupAllowed(reservation, now);
    this.branchesService.assertOpenAt(
      await this.branchesService.getActiveById(reservation.pickupBranchId),
      now,
    );
    await this.customers.assertCanDrive(reservation.customerUserId, now);
    await this.vehiclesService.checkOutForRental(
      reservation.vehicleId,
      dto.odometerKm,
      actorUserId,
      reservation.pickupBranchId,
    );
    reservation.pickupFuelPercent = dto.fuelPercent ?? null;
    reservation.pickupConditionNotes = dto.conditionNotes?.trim() ?? null;
    reservation.pickupAt = now;
    reservation.pickupOdometerKm = dto.odometerKm;
    await this.reservationsRepository.save(reservation);
    await this.recordAdminAudit(actorUserId, 'pickup_reservation', 'reservation', reservation.id, {
      vehicleId: reservation.vehicleId,
      odometerKm: dto.odometerKm,
      plannedStartAt: reservation.startAt.toISOString(),
      actualPickupAt: now.toISOString(),
    });

    return this.getRequiredById(id);
  }

  @Transactional()
  async returnForAdmin(
    id: string,
    dto: ReturnReservationDto,
    actorUserId?: string,
  ): Promise<ReservationResponseDto> {
    const reservation = await this.loadReservationForUpdate(id);
    this.assertReturnAllowed(reservation, dto.odometerKm);
    const returnBranch = await this.branchesService.getActiveById(reservation.returnBranchId);
    await this.vehiclesService.checkInFromRental(
      reservation.vehicleId,
      dto.odometerKm,
      actorUserId,
      returnBranch,
    );
    reservation.returnFuelPercent = dto.fuelPercent ?? null;
    reservation.returnConditionNotes = dto.conditionNotes?.trim() ?? null;
    reservation.returnAt = new Date();
    reservation.returnOdometerKm = dto.odometerKm;
    reservation.status = ReservationStatus.COMPLETED;
    await this.reservationsRepository.save(reservation);
    await this.recordAdminAudit(actorUserId, 'return_reservation', 'reservation', reservation.id, {
      vehicleId: reservation.vehicleId,
      odometerKm: dto.odometerKm,
    });

    return this.getRequiredById(id);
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

  @Transactional()
  async markNoShowForAdmin(id: string, actorUserId?: string): Promise<ReservationResponseDto> {
    const reservation = await this.loadReservationForUpdate(id);
    if (reservation.status === ReservationStatus.NO_SHOW) return this.getRequiredById(id);
    if (reservation.status !== ReservationStatus.CONFIRMED) {
      throw new ConflictException({
        message: 'Only confirmed reservations can be marked as no-show.',
        code: 'NO_SHOW_REQUIRES_CONFIRMED',
      });
    }
    if (reservation.pickupAt !== null) {
      throw new ConflictException({
        message: 'Picked-up reservations cannot be marked as no-show.',
        code: 'NO_SHOW_ALREADY_PICKED_UP',
      });
    }
    if (reservation.startAt.getTime() > Date.now()) {
      throw new ConflictException({
        message: 'A reservation can only be marked as no-show after the scheduled pickup time.',
        code: 'NO_SHOW_TOO_EARLY',
      });
    }
    await this.assertCanRemoveFromItinerary(reservation);
    reservation.status = ReservationStatus.NO_SHOW;
    await this.reservationsRepository.save(reservation);
    await this.recordAdminAudit(
      actorUserId,
      'mark_reservation_no_show',
      'reservation',
      reservation.id,
      { vehicleId: reservation.vehicleId },
    );
    return this.getRequiredById(id);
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
    if (reservation === null)
      throw new NotFoundException({
        message: 'Reservation not found.',
        code: 'RESERVATION_NOT_FOUND',
      });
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

  private async loadReservationForUpdate(id: string): Promise<Reservation> {
    const reservation = await this.reservationsRepository.findByIdForUpdate(id);
    if (reservation === null) {
      throw new NotFoundException({
        message: 'Reservation not found.',
        code: 'RESERVATION_NOT_FOUND',
      });
    }
    return reservation;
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

  private async assertPickupAllowed(reservation: Reservation, now: Date): Promise<void> {
    if (reservation.status !== ReservationStatus.CONFIRMED) {
      throw new ConflictException({
        message: 'Only confirmed reservations can be picked up.',
        code: 'PICKUP_REQUIRES_CONFIRMED_RESERVATION',
      });
    }
    if (reservation.pickupAt !== null) {
      throw new ConflictException({
        message: 'This reservation has already been picked up.',
        code: 'PICKUP_ALREADY_COMPLETED',
      });
    }
    if (now.getTime() < reservation.startAt.getTime()) {
      await this.assertEarlyPickupAllowed(reservation, now);
    }
    if (now.getTime() >= reservation.endAt.getTime()) {
      throw new ConflictException({
        message: 'Pickup is not possible after the scheduled rental end.',
        code: 'PICKUP_AFTER_RENTAL_END',
      });
    }
  }

  private async assertEarlyPickupAllowed(reservation: Reservation, now: Date): Promise<void> {
    if (reservation.startAt.getTime() - now.getTime() > MAX_EARLY_PICKUP_MS) {
      throw new ConflictException({
        message: `Vehicle pickup is allowed at most ${MAX_EARLY_PICKUP_HOURS} hours before the scheduled start (${reservation.startAt.toISOString()}).`,
        code: 'PICKUP_TOO_EARLY',
        params: {
          maxHours: MAX_EARLY_PICKUP_HOURS,
          plannedStartAt: reservation.startAt.toISOString(),
        },
      });
    }
    // Lock the vehicle before inspecting the free interval; reservation creation
    // also locks the vehicle, so a concurrent booking cannot claim this window.
    await this.vehiclesService.getReservationVehicleForUpdate(reservation.vehicleId);
    if (
      await this.reservationsRepository.hasOverlap(
        reservation.vehicleId,
        now,
        reservation.startAt,
        reservation.id,
      )
    ) {
      throw new ConflictException({
        message: 'Another booking prevents pickup before the scheduled start time.',
        code: 'PICKUP_EARLY_RESERVATION_CONFLICT',
      });
    }
    if (
      await this.vehicleBlocksRepository.hasOverlap(reservation.vehicleId, now, reservation.startAt)
    ) {
      throw new ConflictException({
        message: 'Maintenance prevents pickup before the scheduled start time.',
        code: 'PICKUP_EARLY_MAINTENANCE_CONFLICT',
      });
    }
  }

  private assertReturnAllowed(reservation: Reservation, odometerKm: number): void {
    if (reservation.status !== ReservationStatus.CONFIRMED) {
      throw new ConflictException({
        message: 'Only active rentals can be returned.',
        code: 'RETURN_REQUIRES_ACTIVE_RENTAL',
      });
    }
    if (reservation.pickupAt === null || reservation.pickupOdometerKm === null) {
      throw new ConflictException({
        message: 'Vehicle has not been picked up yet.',
        code: 'RETURN_REQUIRES_PICKUP',
      });
    }
    if (reservation.returnAt !== null) {
      throw new ConflictException({
        message: 'Vehicle has already been returned.',
        code: 'RETURN_ALREADY_COMPLETED',
      });
    }
    if (odometerKm < reservation.pickupOdometerKm) {
      throw new BadRequestException({
        message: 'Return odometer cannot be lower than the pickup reading.',
        code: 'RETURN_ODOMETER_BELOW_PICKUP',
      });
    }
  }

  private async prepareQuote(input: PrepareQuoteInput): Promise<ReservationQuote> {
    const vehicle = await this.loadVehicleForQuote(input.vehicleId, input.lockStrategy);
    await this.assertQuoteVehicleAvailability(vehicle, input.startAt, input.endAt);
    const { pickupBranch, returnBranch } = await this.resolveQuoteBranches(
      vehicle,
      input.startAt,
      input.endAt,
      input.pickupBranchId,
      input.returnBranchId,
    );
    const totalPriceCents = this.calculateReservationPriceCents(
      vehicle.dailyRate,
      input.rentalDays,
    );
    return this.buildReservationQuote(
      vehicle,
      pickupBranch,
      returnBranch,
      input.startAt,
      input.endAt,
      input.rentalDays,
      totalPriceCents,
    );
  }

  private loadVehicleForQuote(
    vehicleId: string,
    lockStrategy: VehicleLockStrategy,
  ): Promise<ReservationVehicleSnapshot> {
    // Locking the vehicle serializes pricing, booking, maintenance and fleet updates.
    return lockStrategy === 'lock'
      ? this.vehiclesService.getReservationVehicleForUpdate(vehicleId)
      : this.vehiclesService.getReservationVehicle(vehicleId);
  }

  private async assertQuoteVehicleAvailability(
    vehicle: ReservationVehicleSnapshot,
    startAt: Date,
    endAt: Date,
  ): Promise<void> {
    if (startAt.getTime() <= Date.now()) {
      throw new BadRequestException({
        message: 'A new reservation must start in the future.',
        code: 'RESERVATION_START_IN_PAST',
      });
    }
    await this.branchesService.assertActive(vehicle.branchName);
    if (!isVehicleBookable(vehicle)) {
      throw new ConflictException({
        message: 'Vehicle is unavailable for the selected rental period.',
        code: 'RESERVATION_VEHICLE_UNAVAILABLE',
      });
    }
    if (await this.reservationsRepository.hasOverdueOpenRental(vehicle.id, new Date())) {
      throw new ConflictException({
        message: 'This vehicle has an overdue rental that must be returned first.',
        code: 'RESERVATION_PREVIOUS_RENTAL_OVERDUE',
      });
    }
    if (await this.reservationsRepository.hasOverlap(vehicle.id, startAt, endAt)) {
      throw new ConflictException({
        message: 'Vehicle is already reserved for the selected period. Choose different dates.',
        code: 'RESERVATION_OVERLAP',
      });
    }
    if (await this.vehicleBlocksRepository.hasOverlap(vehicle.id, startAt, endAt)) {
      throw new ConflictException({
        message: 'Vehicle is blocked for maintenance in the selected period.',
        code: 'RESERVATION_MAINTENANCE_CONFLICT',
      });
    }
  }

  private async resolveQuoteBranches(
    vehicle: ReservationVehicleSnapshot,
    startAt: Date,
    endAt: Date,
    pickupBranchId?: string,
    returnBranchId?: string,
  ): Promise<{
    readonly pickupBranch: BranchResponseDto;
    readonly returnBranch: BranchResponseDto | undefined;
  }> {
    const expectedPickupBranchId =
      (await this.reservationsRepository.findPreviousReturnBranch(vehicle.id, startAt)) ??
      vehicle.branchId;
    if (pickupBranchId !== undefined && pickupBranchId !== expectedPickupBranchId) {
      throw new ConflictException({
        message: 'The selected pickup branch does not match the vehicle location.',
        code: 'RESERVATION_PICKUP_BRANCH_MISMATCH',
      });
    }
    const pickupBranch = await this.branchesService.getActiveById(expectedPickupBranchId);
    const returnBranch =
      returnBranchId === undefined
        ? undefined
        : await this.branchesService.getActiveById(returnBranchId);
    this.branchesService.assertOpenAt(pickupBranch, startAt);
    this.branchesService.assertReturnAllowedAt(returnBranch ?? pickupBranch, endAt);
    if (
      await this.reservationsRepository.hasBranchConflict(
        vehicle.id,
        startAt,
        endAt,
        pickupBranch.id,
        returnBranch?.id ?? pickupBranch.id,
      )
    ) {
      throw new ConflictException({
        message: 'Pick-up or return branch conflicts with another reservation',
        code: 'RESERVATION_BRANCH_CONFLICT',
      });
    }
    return { pickupBranch, returnBranch };
  }

  private calculateReservationPriceCents(dailyRate: number, rentalDays: number): number {
    const totalPriceCents = amountToCents(dailyRate) * rentalDays;
    if (!Number.isSafeInteger(totalPriceCents) || totalPriceCents > MAX_TOTAL_PRICE_CENTS) {
      throw new BadRequestException({
        message: 'Rental price exceeds the supported maximum',
        code: 'RESERVATION_PRICE_LIMIT',
      });
    }
    return totalPriceCents;
  }

  private buildReservationQuote(
    vehicle: ReservationVehicleSnapshot,
    pickupBranch: BranchResponseDto,
    returnBranch: BranchResponseDto | undefined,
    startAt: Date,
    endAt: Date,
    rentalDays: number,
    totalPriceCents: number,
  ): ReservationQuote {
    const quote: Omit<ReservationQuote, 'fingerprint'> = {
      vehicleId: vehicle.id,
      pickupBranchId: pickupBranch.id,
      returnBranchId: returnBranch?.id ?? pickupBranch.id,
      pickupBranchName: pickupBranch.name,
      returnBranchName: returnBranch?.name ?? pickupBranch.name,
      vehicleSnapshot: PublicVehicleResponseDto.fromEntity({
        ...vehicle,
        branchName: pickupBranch.name,
      }),
      startAt,
      endAt,
      dailyRate: vehicle.dailyRate,
      rentalDays,
      currency: vehicle.currency,
      totalPriceCents,
      totalPrice: centsToMoney(totalPriceCents),
    };
    return { ...quote, fingerprint: createReservationQuoteFingerprint(quote) };
  }

  private async assertCanRemoveFromItinerary(reservation: Reservation): Promise<void> {
    const vehicle = await this.vehiclesService.getReservationVehicleForUpdate(
      reservation.vehicleId,
    );
    const origin =
      (await this.reservationsRepository.findPreviousReturnBranch(
        vehicle.id,
        reservation.startAt,
        reservation.id,
      )) ?? vehicle.branchId;
    if (
      await this.reservationsRepository.hasFollowingBranchConflict(
        vehicle.id,
        reservation.endAt,
        origin,
        reservation.id,
      )
    ) {
      throw new ConflictException(
        'Cancel or reschedule the dependent reservation first; the vehicle would be at another branch',
      );
    }
  }

  private async recordAdminAudit(
    actorUserId: string | undefined,
    action: string,
    entityType: string,
    entityId: string,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    // Keep the write and its audit entry in the same transaction.
    if (actorUserId !== undefined) {
      if (this.auditService === undefined) {
        throw new Error('AuditService is required for authenticated admin writes');
      }
      await this.auditService.record({
        actorUserId,
        source: AuditSource.REST,
        action,
        entityType,
        entityId,
        metadata,
      });
    }
  }

  private assertValidInterval(startAt: Date, endAt: Date): void {
    if (!Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime())) {
      throw new BadRequestException({
        message: 'Reservation dates must be valid',
        code: 'RESERVATION_INVALID_DATES',
      });
    }
    if (endAt.getTime() <= startAt.getTime()) {
      throw new BadRequestException({
        message: 'The rental end must be later than the start.',
        code: 'RESERVATION_INVALID_DATE_RANGE',
      });
    }
  }

  @Transactional()
  private async applyCustomerChange(
    customerUserId: string,
    input: ReservationChangeInput & {
      readonly quoteFingerprint: string;
      readonly quotedTotalPriceCents: number;
      readonly quotedCurrency: string;
    },
    source: AuditSource = AuditSource.REST,
  ): Promise<ReservationResponseDto> {
    const { reservation, quote } = await this.prepareChange(customerUserId, input);
    if (
      input.quoteFingerprint !== quote.fingerprint ||
      input.quotedTotalPriceCents !== quote.totalPriceCents ||
      input.quotedCurrency !== quote.currency
    ) {
      throw new ConflictException({
        message: 'Reservation terms have changed. Review and accept a new quote.',
        code: 'RESERVATION_QUOTE_CHANGED',
      });
    }
    reservation.startAt = input.startAt;
    reservation.endAt = input.endAt;
    reservation.rentalDays = quote.rentalDays;
    reservation.totalPrice = quote.totalPrice;
    await this.reservationsRepository.save(reservation);
    if (this.auditService === undefined)
      throw new Error('AuditService is required for reservation changes');
    await this.auditService.record({
      actorUserId: customerUserId,
      source,
      action: 'change_reservation',
      entityType: 'reservation',
      entityId: reservation.id,
      metadata: {
        previousStartAt: quote.previousStartAt.toISOString(),
        previousEndAt: quote.previousEndAt.toISOString(),
        startAt: input.startAt.toISOString(),
        endAt: input.endAt.toISOString(),
        previousTotalPrice: quote.previousTotalPrice,
        totalPrice: quote.totalPrice,
      },
    });
    return this.getRequiredById(reservation.id);
  }

  @Transactional()
  private async insertVehicleBlock(
    vehicleId: string,
    dto: CreateVehicleBlockDto,
    actorUserId?: string,
  ): Promise<VehicleBlockResponseDto> {
    // Reservation creation locks this same vehicle row.
    await this.vehiclesService.getReservationVehicleForUpdate(vehicleId);
    if (dto.startAt.getTime() <= Date.now()) {
      throw new BadRequestException({
        message: 'Maintenance start must be in the future',
        code: 'MAINTENANCE_START_IN_PAST',
      });
    }
    if (await this.reservationsRepository.hasOverlap(vehicleId, dto.startAt, dto.endAt)) {
      throw new ConflictException({
        message: 'A confirmed reservation overlaps planned maintenance',
        code: 'MAINTENANCE_RESERVATION_OVERLAP',
      });
    }
    if (await this.vehicleBlocksRepository.hasOverlap(vehicleId, dto.startAt, dto.endAt)) {
      throw new ConflictException({
        message: 'Planned maintenance overlaps another block',
        code: 'MAINTENANCE_BLOCK_OVERLAP',
      });
    }
    const block = await this.vehicleBlocksRepository.insert(
      vehicleId,
      dto.startAt,
      dto.endAt,
      dto.reason.trim(),
    );
    await this.recordAdminAudit(
      actorUserId,
      'create_vehicle_maintenance',
      'vehicle_block',
      block.id,
      {
        vehicleId,
        reason: block.reason,
        startAt: block.startAt.toISOString(),
        endAt: block.endAt.toISOString(),
      },
    );
    return VehicleBlockResponseDto.fromEntity(block);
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
    const quote = await this.prepareQuote({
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
    await this.assertCanRemoveFromItinerary(reservation);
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
