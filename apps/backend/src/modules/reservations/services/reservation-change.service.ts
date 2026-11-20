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

import { NestRateLimiter } from '../../../common/security/nestjs-rate-limiter';
import { UserWriteRateLimiter } from '../../../common/security/user-write-rate-limiter';
import { getBusinessTimeZone } from '../../../common/time/time-zone';
import { amountToCents, centsToMoney } from '../../../common/validation/money';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { BranchesService } from '../../branches/services/branches.service';
import { PublicVehicleResponseDto } from '../../vehicles/dto/public-vehicle-response.dto';
import { isVehicleBookable } from '../../vehicles/entities/vehicle.entity';
import {
  VehiclesService,
  type ReservationVehicleSnapshot,
} from '../../vehicles/services/vehicles.service';
import { validateRentalWindow } from '../domain/rental-policy';
import type { ReservationQuote } from '../domain/reservation-quote';
import { createReservationQuoteFingerprint } from '../domain/reservation-quote-fingerprint';
import { ReservationResponseDto } from '../dto/reservation-response.dto';
import { ReservationStatus, type Reservation } from '../entities/reservation.entity';
import { ReservationsRepository } from '../repositories/reservations.repository';
import { VehicleBlocksRepository } from '../repositories/vehicle-blocks.repository';
import { ReservationQuoteService } from './reservation-quote.service';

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

const RESERVATION_OVERLAP_SQLSTATE = '23P01';

function hasDatabaseErrorCode(error: unknown): error is { code: string } {
  return (
    typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
  );
}

@Injectable()
export class ReservationChangeService {
  private readonly writeLimiter: UserWriteRateLimiter;

  constructor(
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly reservationsRepository: ReservationsRepository,
    private readonly vehiclesService: VehiclesService,
    private readonly branchesService: BranchesService,
    private readonly vehicleBlocksRepository: VehicleBlocksRepository,
    private readonly quoteService: ReservationQuoteService,
    rateLimiter: NestRateLimiter,
    @Optional() private readonly config?: ConfigService,
    @Optional() private readonly auditService?: AuditService,
  ) {
    this.writeLimiter = new UserWriteRateLimiter(rateLimiter);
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
    if (this.auditService === undefined) {
      throw new Error('AuditService is required for reservation changes');
    }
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
    const updated = await this.reservationsRepository.findById(reservation.id);
    if (updated === null) {
      throw new NotFoundException({
        message: 'Reservation not found.',
        code: 'RESERVATION_NOT_FOUND',
      });
    }
    return ReservationResponseDto.fromEntity(updated);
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
    const totalPriceCents = this.quoteService.calculateReservationPriceCents(
      reservation.dailyRateSnapshot,
      rentalDays,
    );
    const quote = this.buildChangeQuote(reservation, vehicle, input, rentalDays, totalPriceCents);
    return { reservation, quote };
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
        await this.quoteService.assertCanRemoveFromItinerary(reservation);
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
}
