import { calculateReturnCharges } from '../domain/return-charges';
import { DriverVerificationResponseDto } from '../dto/driver-verification-response.dto';
import { CustomersService } from '../../customers/services/customers.service';
import { PaginatedResponseDto, toPage } from '../../../common/dto/paginated-response.dto';
import { createHash } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, QueryFailedError, type EntityManager } from 'typeorm';

import { getLocalDayBounds } from '../../../common/time/time-zone';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { validateRentalWindow, MAX_TOTAL_PRICE_CENTS } from '../domain/rental-policy';
import { createReservationQuoteFingerprint } from '../domain/reservation-quote-fingerprint';
import type { ReservationQuote } from '../domain/reservation-quote';
import { BranchesService } from '../../branches/services/branches.service';
import { PublicVehicleResponseDto } from '../../vehicles/dto/public-vehicle-response.dto';
import { VehicleStatus } from '../../vehicles/entities/vehicle.entity';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { AdminReservationsQueryDto } from '../dto/admin-reservations-query.dto';
import { CustomerReservationsQueryDto } from '../dto/customer-reservations-query.dto';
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
  constructor(
    private readonly dataSource: DataSource,
    private readonly reservationsRepository: ReservationsRepository,
    private readonly vehiclesService: VehiclesService,
    private readonly branchesService: BranchesService,
    private readonly vehicleBlocksRepository: VehicleBlocksRepository,
    private readonly customers: CustomersService,
    @Optional() private readonly config?: ConfigService,
    @Optional() private readonly auditService?: AuditService,
  ) {}

  async findAvailableVehiclesPage(
    query: AvailabilityQueryDto,
  ): Promise<PaginatedResponseDto<PublicVehicleResponseDto>> {
    const [items, total] = await Promise.all([
      this.findAvailableVehicles(query),
      this.vehiclesService.countAvailable(query, query.startAt, query.endAt),
    ]);
    return toPage(items, total, query.page, query.limit);
  }

  async findByCustomerPage(
    userId: string,
    query: CustomerReservationsQueryDto,
  ): Promise<PaginatedResponseDto<ReservationResponseDto>> {
    const [items, total] = await Promise.all([
      this.findByCustomerUserId(userId, query),
      this.reservationsRepository.countByCustomerUserId(userId),
    ]);
    return toPage(items, total, query.page, query.limit);
  }

  async findForAdminPage(
    query: AdminReservationsQueryDto,
  ): Promise<PaginatedResponseDto<ReservationResponseDto>> {
    const [items, total] = await Promise.all([
      this.findForAdmin(query),
      this.reservationsRepository.countForAdmin({
        page: query.page,
        limit: query.limit,
        status: query.status,
        query: query.query,
        startFrom: query.startFrom === undefined ? undefined : new Date(query.startFrom),
        startTo: query.startTo === undefined ? undefined : new Date(query.startTo),
        order: query.order,
      }),
    ]);
    return toPage(items, total, query.page, query.limit);
  }

  async findOverdueRentalsForAdminPage(
    page: number,
    limit: number,
  ): Promise<PaginatedResponseDto<ReservationResponseDto>> {
    const now = new Date();
    const [rows, total] = await Promise.all([
      this.reservationsRepository.findOverdueRentals(now, page, limit),
      this.reservationsRepository.countOverdueRentals(now),
    ]);
    return toPage(rows.map(ReservationResponseDto.fromEntity), total, page, limit);
  }

  async findAvailableVehicles(query: AvailabilityQueryDto): Promise<PublicVehicleResponseDto[]> {
    validateRentalWindow(
      query.startAt,
      query.endAt,
      this.config?.get<string>('BUSINESS_TIME_ZONE') ?? 'Europe/Prague',
      new Date(),
    );

    return this.vehiclesService.searchAvailable(
      {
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
      this.config?.get<string>('BUSINESS_TIME_ZONE') ?? 'Europe/Prague',
      new Date(),
    );
    // Use the same locked availability and pricing rules as the final booking.
    return this.dataSource.transaction((manager) =>
      this.prepareQuote(
        manager,
        input.vehicleId,
        input.startAt,
        input.endAt,
        rentalDays,
        input.pickupBranchId,
        input.returnBranchId,
      ),
    );
  }

  async quoteChangeForCustomer(
    customerUserId: string,
    input: ReservationChangeInput,
  ): Promise<ReservationChangeQuote> {
    return this.dataSource.transaction(
      async (manager) => (await this.prepareChange(manager, customerUserId, input)).quote,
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
    try {
      return await this.dataSource.transaction(async (manager) => {
        const { reservation, quote } = await this.prepareChange(manager, customerUserId, input);
        if (
          input.quoteFingerprint !== quote.fingerprint ||
          input.quotedTotalPriceCents !== quote.totalPriceCents ||
          input.quotedCurrency !== quote.currency
        ) {
          throw new ConflictException(
            'Reservation terms changed. Review and approve a new change quote.',
          );
        }
        await this.reservationsRepository.recordAmendment(manager, {
          reservationId: reservation.id,
          customerUserId,
          previousStartAt: reservation.startAt,
          previousEndAt: reservation.endAt,
          startAt: input.startAt,
          endAt: input.endAt,
          previousRentalDays: reservation.rentalDays,
          rentalDays: quote.rentalDays,
          previousTotalPrice: reservation.totalPrice,
          totalPrice: quote.totalPrice,
          fingerprint: quote.fingerprint,
          source,
        });
        reservation.startAt = input.startAt;
        reservation.endAt = input.endAt;
        reservation.rentalDays = quote.rentalDays;
        reservation.totalPrice = quote.totalPrice;
        await this.reservationsRepository.saveWithManager(manager, reservation);
        if (this.auditService === undefined)
          throw new Error('AuditService is required for reservation changes');
        await this.auditService.record(
          {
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
          },
          manager,
        );
        return this.getRequiredById(reservation.id, manager);
      });
    } catch (error: unknown) {
      if (
        error instanceof QueryFailedError &&
        hasDatabaseErrorCode(error.driverError) &&
        error.driverError.code === RESERVATION_OVERLAP_SQLSTATE
      ) {
        throw new ConflictException('Changed dates conflict with a reservation or maintenance');
      }
      throw error;
    }
  }

  private async prepareChange(
    manager: EntityManager,
    customerUserId: string,
    input: ReservationChangeInput,
  ): Promise<{ reservation: Reservation; quote: ReservationChangeQuote }> {
    // Same reservation -> vehicle lock order as pickup/return/cancellation.
    const reservation = await this.reservationsRepository.findByIdForUpdate(
      manager,
      input.reservationId,
    );
    if (reservation === null || reservation.customerUserId !== customerUserId) {
      throw new NotFoundException('Reservation not found');
    }
    const now = new Date();
    if (
      reservation.status !== ReservationStatus.CONFIRMED ||
      reservation.returnAt !== null ||
      now >= reservation.endAt ||
      (reservation.pickupAt === null && now >= reservation.startAt)
    ) {
      throw new ConflictException('Only future reservations or current rentals can be changed');
    }
    const isPickedUp = reservation.pickupAt !== null;
    if (
      isPickedUp &&
      (input.startAt.getTime() !== reservation.startAt.getTime() ||
        input.endAt <= reservation.endAt)
    ) {
      throw new ConflictException('A picked-up rental can only extend its end time');
    }
    if (
      input.startAt.getTime() === reservation.startAt.getTime() &&
      input.endAt.getTime() === reservation.endAt.getTime()
    ) {
      throw new BadRequestException('Provide a different rental period');
    }
    const rentalDays = validateRentalWindow(
      input.startAt,
      input.endAt,
      this.config?.get<string>('BUSINESS_TIME_ZONE') ?? 'Europe/Prague',
      isPickedUp ? new Date(reservation.startAt.getTime() - 1) : now,
    );
    const vehicle = await this.vehiclesService.getReservationVehicleForUpdate(
      manager,
      reservation.vehicleId,
    );
    if (
      !vehicle.isActive ||
      vehicle.status === VehicleStatus.INACTIVE ||
      vehicle.status === VehicleStatus.MAINTENANCE
    ) {
      throw new ConflictException('Vehicle is not available');
    }
    if (
      (await this.reservationsRepository.hasOverlap(
        manager,
        vehicle.id,
        input.startAt,
        input.endAt,
        reservation.id,
      )) ||
      (await this.vehicleBlocksRepository.hasOverlap(
        manager,
        vehicle.id,
        input.startAt,
        input.endAt,
      ))
    ) {
      throw new ConflictException('Changed dates conflict with a reservation or maintenance');
    }
    if (!isPickedUp) {
      if (await this.reservationsRepository.hasOverdueOpenRental(manager, vehicle.id, now)) {
        throw new ConflictException('Vehicle has an overdue rental awaiting return');
      }
      if (input.startAt.getTime() !== reservation.startAt.getTime()) {
        await this.assertCanRemoveFromItinerary(manager, reservation);
      }
      const pickupBranchId =
        (await this.reservationsRepository.findPreviousReturnBranch(
          manager,
          vehicle.id,
          input.startAt,
          reservation.id,
        )) ?? vehicle.branchId;
      if (pickupBranchId !== reservation.pickupBranchId) {
        throw new ConflictException('Changed dates do not preserve the planned pickup branch');
      }
      this.branchesService.assertOpenAt(
        await this.branchesService.getActiveById(reservation.pickupBranchId, manager),
        input.startAt,
      );
    }
    this.branchesService.assertOpenAt(
      await this.branchesService.getActiveById(reservation.returnBranchId, manager),
      input.endAt,
    );
    if (
      await this.reservationsRepository.hasBranchConflict(
        manager,
        vehicle.id,
        input.startAt,
        input.endAt,
        reservation.pickupBranchId,
        reservation.returnBranchId,
        reservation.id,
      )
    ) {
      throw new ConflictException('Changed dates conflict with the vehicle branch itinerary');
    }
    // Preserve agreed daily rate, deposit and the existing total mileage allowance.
    const totalPriceCents = Math.round(reservation.dailyRateSnapshot * 100) * rentalDays;
    if (!Number.isSafeInteger(totalPriceCents) || totalPriceCents > MAX_TOTAL_PRICE_CENTS) {
      throw new BadRequestException('Rental price exceeds the supported maximum');
    }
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
      totalPrice: totalPriceCents / 100,
      depositAmount: reservation.depositAmountSnapshot,
      depositAmountCents: Math.round(reservation.depositAmountSnapshot * 100),
      includedKmSnapshot: reservation.includedKmSnapshot,
      extraKmRateSnapshot: reservation.extraKmRateSnapshot,
      lateReturnHourlyRateSnapshot: reservation.lateReturnHourlyRateSnapshot,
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
      reservation,
      quote: {
        ...terms,
        fingerprint,
        reservationId: reservation.id,
        previousStartAt: reservation.startAt,
        previousEndAt: reservation.endAt,
        previousTotalPrice: reservation.totalPrice,
        priceDifference: (totalPriceCents - Math.round(reservation.totalPrice * 100)) / 100,
      },
    };
  }

  deleteExpiredIdempotencyKeys(cutoff: Date, limit: number): Promise<number> {
    return this.reservationsRepository.deleteExpiredIdempotencyKeys(cutoff, limit);
  }

  async create(
    dto: CreateReservationInput,
    manager?: EntityManager,
  ): Promise<ReservationResponseDto> {
    if (dto.idempotencyKey !== undefined && !IDEMPOTENCY_KEY_PATTERN.test(dto.idempotencyKey)) {
      throw new BadRequestException(
        'Idempotency-Key must be 1-128 printable ASCII characters without whitespace',
      );
    }
    try {
      const isExternalTransaction = manager !== undefined;
      const performCreate = async (transactionManager: EntityManager): Promise<string> => {
        const transaction = transactionManager;
        if (dto.idempotencyKey !== undefined) {
          const priorReservationId = await this.reservationsRepository.claimIdempotencyKey(
            transaction,
            dto.customerUserId,
            dto.idempotencyKey,
            reservationRequestHash(dto),
          );
          if (priorReservationId !== null) return priorReservationId;
        }
        const rentalDays = validateRentalWindow(
          dto.startAt,
          dto.endAt,
          this.config?.get<string>('BUSINESS_TIME_ZONE') ?? 'Europe/Prague',
          new Date(),
        );
        const quote = await this.prepareQuote(
          transaction,
          dto.vehicleId,
          dto.startAt,
          dto.endAt,
          rentalDays,
          dto.pickupBranchId,
          dto.returnBranchId,
        );
        if (
          dto.quotedTotalPriceCents !== undefined &&
          (dto.quotedTotalPriceCents !== quote.totalPriceCents ||
            dto.quotedCurrency !== quote.currency)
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

        const reservation = await this.reservationsRepository.create(transaction, {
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
          depositAmountSnapshot: quote.depositAmount,
          includedKmSnapshot: quote.includedKmSnapshot,
          extraKmRateSnapshot: quote.extraKmRateSnapshot,
          lateReturnHourlyRateSnapshot: quote.lateReturnHourlyRateSnapshot,
        });
        // Record REST creation here; MCP writes have their own audit source.
        if (this.auditService !== undefined && !isExternalTransaction) {
          await this.auditService.record(
            {
              actorUserId: dto.customerUserId,
              source: AuditSource.REST,
              action: 'create_reservation',
              entityType: 'reservation',
              entityId: reservation.id,
              metadata: { vehicleId: quote.vehicleId },
            },
            transaction,
          );
        }

        if (dto.idempotencyKey !== undefined) {
          await this.reservationsRepository.completeIdempotencyKey(
            transaction,
            dto.customerUserId,
            dto.idempotencyKey,
            reservation.id,
          );
        }
        return reservation.id;
      };
      const reservationId =
        manager === undefined
          ? await this.dataSource.transaction(performCreate)
          : await performCreate(manager);

      return this.getRequiredById(reservationId, manager);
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
    manager: EntityManager,
  ): Promise<{ startAt: Date; endAt: Date }> {
    const block = await this.vehicleBlocksRepository.findById(manager, blockId, vehicleId);
    if (block === null) throw new NotFoundException('Maintenance block not found for this vehicle');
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
      throw new BadRequestException('Maintenance start must be in the future');
    }
    if (dto.reason.trim() === '') {
      throw new BadRequestException('Maintenance reason is required');
    }

    try {
      return await this.dataSource.transaction(async (manager) => {
        // Reservation creation locks this same vehicle row.
        await this.vehiclesService.getReservationVehicleForUpdate(manager, vehicleId);
        if (dto.startAt.getTime() <= Date.now()) {
          throw new BadRequestException('Maintenance start must be in the future');
        }
        if (
          await this.reservationsRepository.hasOverlap(manager, vehicleId, dto.startAt, dto.endAt)
        ) {
          throw new ConflictException('A confirmed reservation overlaps planned maintenance');
        }
        if (
          await this.vehicleBlocksRepository.hasOverlap(manager, vehicleId, dto.startAt, dto.endAt)
        ) {
          throw new ConflictException('Planned maintenance overlaps another block');
        }
        const block = await this.vehicleBlocksRepository.insert(
          manager,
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
          manager,
        );
        return VehicleBlockResponseDto.fromEntity(block);
      });
    } catch (error: unknown) {
      if (
        error instanceof QueryFailedError &&
        hasDatabaseErrorCode(error.driverError) &&
        error.driverError.code === RESERVATION_OVERLAP_SQLSTATE
      ) {
        throw new ConflictException('Planned maintenance overlaps another block');
      }
      throw error;
    }
  }

  async deleteVehicleBlockForAdmin(
    vehicleId: string,
    blockId: string,
    actorUserId?: string,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.vehiclesService.getReservationVehicleForUpdate(manager, vehicleId);
      const deletedBlock = await this.vehicleBlocksRepository.delete(manager, blockId, vehicleId);
      if (deletedBlock === null) {
        throw new NotFoundException('Maintenance block not found');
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
        manager,
      );
    });
  }

  /**
   * Customer-facing lookup shared by REST/MCP. Never return a record unless
   * its immutable account owner matches the authenticated customer's user ID.
   */
  async getByCustomerId(id: string, customerUserId: string): Promise<ReservationResponseDto> {
    const reservation = await this.reservationsRepository.findById(id);
    if (reservation === null || reservation.customerUserId !== customerUserId) {
      throw new NotFoundException('Reservation not found');
    }
    return ReservationResponseDto.fromEntity(reservation);
  }

  /** Administrator lookup: no ownership filter, so it must stay behind RolesGuard. */
  async getForAdmin(id: string): Promise<AdminReservationResponseDto> {
    const reservation = await this.reservationsRepository.findById(id);
    if (reservation === null) {
      throw new NotFoundException('Reservation not found');
    }
    return AdminReservationResponseDto.fromReservation(reservation);
  }

  async findByCustomerUserId(
    customerUserId: string,
    query: CustomerReservationsQueryDto = new CustomerReservationsQueryDto(),
  ): Promise<ReservationResponseDto[]> {
    const reservations = await this.reservationsRepository.findByCustomerUserId(
      customerUserId,
      query.page,
      query.limit,
    );
    return reservations.map(ReservationResponseDto.fromEntity);
  }

  hasFutureConfirmedReservation(vehicleId: string, manager?: EntityManager): Promise<boolean> {
    return this.reservationsRepository.hasFutureConfirmedReservation(
      vehicleId,
      new Date(),
      manager,
    );
  }

  async findForAdmin(query: AdminReservationsQueryDto): Promise<ReservationResponseDto[]> {
    const startFrom = query.startFrom === undefined ? undefined : new Date(query.startFrom);
    const startTo = query.startTo === undefined ? undefined : new Date(query.startTo);

    if (
      startFrom !== undefined &&
      startTo !== undefined &&
      startTo.getTime() < startFrom.getTime()
    ) {
      throw new BadRequestException('startTo must not be before startFrom');
    }

    const reservations = await this.reservationsRepository.findForAdmin({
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
    const timeZone = this.config?.get<string>('BUSINESS_TIME_ZONE') ?? 'Europe/Prague';
    const { start, end } = getLocalDayBounds(new Date(), timeZone);
    return this.reservationsRepository.getAdminStats(start, end);
  }

  async getDriverVerificationForAdmin(id: string): Promise<DriverVerificationResponseDto> {
    const reservation = await this.reservationsRepository.findById(id);
    if (reservation === null) throw new NotFoundException('Reservation not found');
    return { snapshot: reservation.driverVerificationSnapshot ?? null };
  }

  async pickupForAdmin(
    id: string,
    dto: PickupReservationDto,
    actorUserId?: string,
  ): Promise<ReservationResponseDto> {
    await this.dataSource.transaction(async (manager) => {
      const reservation = await this.reservationsRepository.findByIdForUpdate(manager, id);
      if (reservation === null) {
        throw new NotFoundException('Reservation not found');
      }
      if (reservation.status !== ReservationStatus.CONFIRMED) {
        throw new ConflictException('Only confirmed reservations can be picked up');
      }
      if (reservation.pickupAt !== null) {
        throw new ConflictException('Reservation has already been picked up');
      }

      const now = new Date();
      if (now.getTime() < reservation.startAt.getTime()) {
        throw new ConflictException('Reservation cannot be picked up before its start time');
      }
      if (now.getTime() >= reservation.endAt.getTime()) {
        throw new ConflictException('Reservation cannot be picked up after its end time');
      }

      this.branchesService.assertOpenAt(
        await this.branchesService.getActiveById(reservation.pickupBranchId, manager),
        now,
      );
      await this.customers.assertCanDrive(reservation.customerUserId, manager, now);
      await this.vehiclesService.checkOutForRental(
        manager,
        reservation.vehicleId,
        dto.odometerKm,
        actorUserId,
        reservation.pickupBranchId,
      );

      reservation.pickupFuelPercent = dto.fuelPercent ?? null;
      reservation.pickupConditionNotes = dto.conditionNotes?.trim() ?? null;
      reservation.pickupAt = now;
      reservation.pickupOdometerKm = dto.odometerKm;
      await this.reservationsRepository.saveWithManager(manager, reservation);
      await this.recordAdminAudit(
        actorUserId,
        'pickup_reservation',
        'reservation',
        reservation.id,
        { vehicleId: reservation.vehicleId, odometerKm: dto.odometerKm },
        manager,
      );
    });

    return this.getRequiredById(id);
  }

  async returnForAdmin(
    id: string,
    dto: ReturnReservationDto,
    actorUserId?: string,
  ): Promise<ReservationResponseDto> {
    await this.dataSource.transaction(async (manager) => {
      const reservation = await this.reservationsRepository.findByIdForUpdate(manager, id);
      if (reservation === null) {
        throw new NotFoundException('Reservation not found');
      }
      if (reservation.status !== ReservationStatus.CONFIRMED) {
        throw new ConflictException('Only active reservations can be returned');
      }
      if (reservation.pickupAt === null || reservation.pickupOdometerKm === null) {
        throw new ConflictException('Reservation has not been picked up');
      }
      if (reservation.returnAt !== null) {
        throw new ConflictException('Reservation has already been returned');
      }
      if (dto.odometerKm < reservation.pickupOdometerKm) {
        throw new BadRequestException('Return odometer cannot be lower than pick-up odometer');
      }

      const returnBranch = await this.branchesService.getActiveById(
        reservation.returnBranchId,
        manager,
      );
      await this.vehiclesService.checkInFromRental(
        manager,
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
      const charges = calculateReturnCharges({
        includedKmSnapshot: reservation.includedKmSnapshot,
        extraKmRateSnapshot: reservation.extraKmRateSnapshot,
        lateReturnHourlyRateSnapshot: reservation.lateReturnHourlyRateSnapshot,
        pickupOdometerKm: reservation.pickupOdometerKm,
        returnOdometerKm: dto.odometerKm,
        endAt: reservation.endAt,
        returnAt: reservation.returnAt,
      });
      if (charges.length > 0) {
        const existingCharges = await this.reservationsRepository.findChargesTotal(
          manager,
          reservation.id,
        );
        const billedCents =
          Math.round(reservation.totalPrice * 100) +
          Math.round(existingCharges * 100) +
          charges.reduce((sum, charge) => sum + Math.round(charge.amount * 100), 0);
        if (!Number.isSafeInteger(billedCents) || billedCents > MAX_TOTAL_PRICE_CENTS)
          throw new BadRequestException('Return charges exceed the supported bill total');
      }
      if (charges.length > 0 && actorUserId === undefined)
        throw new BadRequestException('An administrator is required to record automatic charges');
      await this.reservationsRepository.saveWithManager(manager, reservation);
      if (charges.length > 0 && actorUserId !== undefined) {
        await this.reservationsRepository.insertReturnCharges(
          manager,
          reservation.id,
          reservation.currency,
          actorUserId,
          charges,
        );
      }
      await this.recordAdminAudit(
        actorUserId,
        'return_reservation',
        'reservation',
        reservation.id,
        { vehicleId: reservation.vehicleId, odometerKm: dto.odometerKm, automaticCharges: charges },
        manager,
      );
    });

    return this.getRequiredById(id);
  }

  async cancel(
    id: string,
    customerUserId: string,
    manager?: EntityManager,
    cancellationReason?: string,
  ): Promise<ReservationResponseDto> {
    if (
      cancellationReason !== undefined &&
      (!cancellationReason.trim() || cancellationReason.trim().length > 500)
    ) {
      throw new BadRequestException('Cancellation reason must contain 1–500 characters');
    }
    const isExternalTransaction = manager !== undefined;
    const performCancel = async (transactionManager: EntityManager): Promise<void> => {
      const manager = transactionManager;
      const reservation = await this.reservationsRepository.findByIdForUpdate(manager, id);
      if (reservation === null || reservation.customerUserId !== customerUserId) {
        throw new NotFoundException('Reservation not found');
      }
      if (reservation.status === ReservationStatus.CANCELLED) return;
      if (reservation.status !== ReservationStatus.CONFIRMED) {
        throw new ConflictException('Closed reservation cannot be cancelled');
      }
      if (reservation.pickupAt !== null) {
        throw new ConflictException('Picked-up reservation cannot be cancelled');
      }
      if (reservation.startAt.getTime() <= Date.now()) {
        throw new ConflictException('Reservation can no longer be cancelled after pick-up time');
      }
      await this.assertCanRemoveFromItinerary(manager, reservation);
      reservation.status = ReservationStatus.CANCELLED;
      reservation.cancelledAt = new Date();
      reservation.cancellationReason = cancellationReason?.trim() ?? null;
      await this.reservationsRepository.saveWithManager(manager, reservation);
      if (this.auditService !== undefined && !isExternalTransaction) {
        await this.auditService.record(
          {
            actorUserId: customerUserId,
            source: AuditSource.REST,
            action: 'cancel_reservation',
            entityType: 'reservation',
            entityId: reservation.id,
            metadata: {
              vehicleId: reservation.vehicleId,
              cancellationReason: reservation.cancellationReason,
            },
          },
          manager,
        );
      }
    };
    if (manager === undefined) {
      await this.dataSource.transaction(performCancel);
    } else {
      await performCancel(manager);
    }
    return this.getRequiredById(id, manager);
  }

  async markNoShowForAdmin(id: string, actorUserId?: string): Promise<ReservationResponseDto> {
    await this.dataSource.transaction(async (manager) => {
      const reservation = await this.reservationsRepository.findByIdForUpdate(manager, id);
      if (reservation === null) throw new NotFoundException('Reservation not found');
      if (reservation.status === ReservationStatus.NO_SHOW) return;
      if (reservation.status !== ReservationStatus.CONFIRMED) {
        throw new ConflictException('Only confirmed reservations can be marked as no-show');
      }
      if (reservation.pickupAt !== null) {
        throw new ConflictException('Picked-up reservation cannot be marked as no-show');
      }
      if (reservation.startAt.getTime() > Date.now()) {
        throw new ConflictException('Reservation cannot be marked as no-show before pick-up time');
      }
      await this.assertCanRemoveFromItinerary(manager, reservation);
      reservation.status = ReservationStatus.NO_SHOW;
      await this.reservationsRepository.saveWithManager(manager, reservation);
      await this.recordAdminAudit(
        actorUserId,
        'mark_reservation_no_show',
        'reservation',
        reservation.id,
        { vehicleId: reservation.vehicleId },
        manager,
      );
    });
    return this.getRequiredById(id);
  }

  async getPaymentContext(
    id: string,
    manager?: EntityManager,
  ): Promise<{
    readonly id: string;
    readonly currency: string;
    readonly totalPrice: number;
    readonly depositAmountSnapshot: number;
    readonly canCollectPayment: boolean;
    readonly isCompleted: boolean;
    readonly customerUserId: string | null;
  }> {
    const reservation =
      manager === undefined
        ? await this.reservationsRepository.findById(id)
        : await this.reservationsRepository.findByIdForUpdate(manager, id);
    if (reservation === null) throw new NotFoundException('Reservation not found');
    return {
      id: reservation.id,
      currency: reservation.currency,
      totalPrice: reservation.totalPrice,
      depositAmountSnapshot: reservation.depositAmountSnapshot,
      canCollectPayment:
        reservation.status !== ReservationStatus.CANCELLED &&
        reservation.status !== ReservationStatus.NO_SHOW,
      customerUserId: reservation.customerUserId,
      isCompleted: reservation.status === ReservationStatus.COMPLETED,
    };
  }

  private async getRequiredById(
    id: string,
    manager?: EntityManager,
  ): Promise<ReservationResponseDto> {
    const reservation = await this.reservationsRepository.findById(id, manager);
    if (reservation === null) {
      throw new NotFoundException('Reservation not found');
    }
    return ReservationResponseDto.fromEntity(reservation);
  }

  private async prepareQuote(
    manager: EntityManager,
    vehicleId: string,
    startAt: Date,
    endAt: Date,
    rentalDays: number,
    pickupBranchId?: string,
    returnBranchId?: string,
  ): Promise<ReservationQuote> {
    // Locking the vehicle serializes pricing, booking, maintenance and fleet updates.
    const vehicle = await this.vehiclesService.getReservationVehicleForUpdate(manager, vehicleId);
    if (startAt.getTime() <= Date.now()) {
      throw new BadRequestException('Reservation start must be in the future');
    }
    await this.branchesService.assertActive(vehicle.branchName, manager);
    if (
      !vehicle.isActive ||
      vehicle.status === VehicleStatus.INACTIVE ||
      vehicle.status === VehicleStatus.MAINTENANCE
    ) {
      throw new ConflictException('Vehicle is not available for the selected rental period');
    }
    if (await this.reservationsRepository.hasOverdueOpenRental(manager, vehicle.id, new Date())) {
      throw new ConflictException('Vehicle has an overdue rental awaiting return');
    }
    if (await this.reservationsRepository.hasOverlap(manager, vehicle.id, startAt, endAt)) {
      throw new ConflictException('Vehicle is already reserved for the selected interval');
    }
    if (await this.vehicleBlocksRepository.hasOverlap(manager, vehicle.id, startAt, endAt)) {
      throw new ConflictException('Vehicle has planned maintenance in this interval');
    }

    const expectedPickupBranchId =
      (await this.reservationsRepository.findPreviousReturnBranch(manager, vehicle.id, startAt)) ??
      vehicle.branchId;
    if (pickupBranchId !== undefined && pickupBranchId !== expectedPickupBranchId) {
      throw new ConflictException('Pick-up branch must match the planned vehicle location');
    }
    const pickupBranch = await this.branchesService.getActiveById(expectedPickupBranchId, manager);
    const returnBranch =
      returnBranchId === undefined
        ? undefined
        : await this.branchesService.getActiveById(returnBranchId, manager);
    this.branchesService.assertOpenAt(pickupBranch, startAt);
    this.branchesService.assertOpenAt(returnBranch ?? pickupBranch, endAt);
    if (
      await this.reservationsRepository.hasBranchConflict(
        manager,
        vehicle.id,
        startAt,
        endAt,
        pickupBranch.id,
        returnBranch?.id ?? pickupBranch.id,
      )
    ) {
      throw new ConflictException('Pick-up or return branch conflicts with another reservation');
    }
    const dailyRateCents = Math.round(vehicle.dailyRate * 100);
    const totalPriceCents = dailyRateCents * rentalDays;
    if (!Number.isSafeInteger(totalPriceCents) || totalPriceCents > MAX_TOTAL_PRICE_CENTS) {
      throw new BadRequestException('Rental price exceeds the supported maximum');
    }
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
      includedKmSnapshot:
        vehicle.includedKmPerDay == null ? null : vehicle.includedKmPerDay * rentalDays,
      extraKmRateSnapshot: vehicle.extraKmRate ?? 0,
      lateReturnHourlyRateSnapshot: vehicle.lateReturnHourlyRate ?? 0,
      totalPriceCents,
      depositAmount: vehicle.depositAmount,
      depositAmountCents: Math.round(vehicle.depositAmount * 100),
      totalPrice: totalPriceCents / 100,
    };
    return { ...quote, fingerprint: createReservationQuoteFingerprint(quote) };
  }

  private async assertCanRemoveFromItinerary(
    manager: EntityManager,
    reservation: Reservation,
  ): Promise<void> {
    const vehicle = await this.vehiclesService.getReservationVehicleForUpdate(
      manager,
      reservation.vehicleId,
    );
    const origin =
      (await this.reservationsRepository.findPreviousReturnBranch(
        manager,
        vehicle.id,
        reservation.startAt,
        reservation.id,
      )) ?? vehicle.branchId;
    if (
      await this.reservationsRepository.hasFollowingBranchConflict(
        manager,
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
    manager: EntityManager,
  ): Promise<void> {
    // Keep the write and its audit entry in the same transaction.
    if (actorUserId !== undefined) {
      if (this.auditService === undefined) {
        throw new Error('AuditService is required for authenticated admin writes');
      }
      await this.auditService.record(
        {
          actorUserId,
          source: AuditSource.REST,
          action,
          entityType,
          entityId,
          metadata,
        },
        manager,
      );
    }
  }

  private assertValidInterval(startAt: Date, endAt: Date): void {
    if (!Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime())) {
      throw new BadRequestException('Reservation dates must be valid');
    }
    if (endAt.getTime() <= startAt.getTime()) {
      throw new BadRequestException('Reservation end must be after reservation start');
    }
  }
}
