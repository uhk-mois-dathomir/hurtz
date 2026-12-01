import { Transactional } from '@nestjs-cls/transactional';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { isExclusionViolation } from '../../../common/database/postgres-errors';
import { sha256Hex } from '../../../common/security/hash';
import { UserWriteRateLimiter } from '../../../common/security/user-write-rate-limiter';
import { getBusinessTimeZone } from '../../../common/time/time-zone';
import { fromMoneyCents, toMoneyCents } from '../../../common/validation/money';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { BranchesService } from '../../branches/services/branches.service';
import { PublicVehicleResponseDto } from '../../vehicles/dto/public-vehicle-response.dto';
import {
  VehiclesService,
  type ReservationVehicleSnapshot,
} from '../../vehicles/services/vehicles.service';
import { validateRentalWindow } from '../domain/rental-policy';
import {
  findCustomerReservationForUpdateOrThrow,
  findReservationDtoOrThrow,
  findReservationForUpdateOrThrow,
} from '../domain/reservation-helpers';
import type { ReservationQuote } from '../domain/reservation-quote';
import { createReservationQuoteFingerprint } from '../domain/reservation-quote-fingerprint';
import type { ReservationResponseDto } from '../dto/reservation-response.dto';
import { ReservationStatus, type Reservation } from '../entities/reservation.entity';
import { ReservationsRepository } from '../repositories/reservations.repository';
import { VehicleBlocksRepository } from '../repositories/vehicle-blocks.repository';
import { ReservationQuoteService } from './reservation-quote.service';

export interface ReservationChangeInput {
  readonly reservationId: string;
  readonly startAt: Date;
  readonly endAt: Date;
}

export interface ApprovedReservationChangeInput extends ReservationChangeInput {
  readonly quoteFingerprint: string;
  readonly quotedTotalPriceCents: number;
  readonly quotedCurrency: string;
}

type ReservationLoader = (reservationId: string) => Promise<Reservation>;

export interface ReservationChangeQuote extends ReservationQuote {
  readonly reservationId: string;
  readonly previousStartAt: Date;
  readonly previousEndAt: Date;
  readonly previousTotalPrice: number;
  readonly priceDifference: number;
}

/**
 * Picked-up rentals keep their original (past) startAt when extending endAt.
 * Anchoring validation 1 ms before startAt lets validateRentalWindow enforce
 * duration and ordering rules without rejecting the already-elapsed pickup time.
 */
function rentalWindowReferenceTime(reservation: Reservation, isPickedUp: boolean, now: Date): Date {
  return isPickedUp ? new Date(reservation.startAt.getTime() - 1) : now;
}

@Injectable()
export class ReservationChangeService {
  constructor(
    private readonly reservationsRepository: ReservationsRepository,
    private readonly vehiclesService: VehiclesService,
    private readonly branchesService: BranchesService,
    private readonly vehicleBlocksRepository: VehicleBlocksRepository,
    private readonly quoteService: ReservationQuoteService,
    private readonly writeLimiter: UserWriteRateLimiter,
    private readonly config: ConfigService,
    private readonly auditService: AuditService,
  ) {}

  @Transactional()
  async quoteChangeForCustomer(
    customerUserId: string,
    input: ReservationChangeInput,
  ): Promise<ReservationChangeQuote> {
    return (await this.prepareChange(this.customerReservationLoader(customerUserId), input)).quote;
  }

  /** Administrator variant: same pricing and availability rules, no ownership filter. */
  @Transactional()
  async quoteChangeForAdmin(input: ReservationChangeInput): Promise<ReservationChangeQuote> {
    return (await this.prepareChange(this.anyReservationLoader(), input)).quote;
  }

  async changeForCustomer(
    customerUserId: string,
    input: ApprovedReservationChangeInput,
    source: AuditSource = AuditSource.REST,
  ): Promise<ReservationResponseDto> {
    await this.writeLimiter.assertAllowed(customerUserId);
    return this.runChange(() =>
      this.applyChange(this.customerReservationLoader(customerUserId), input, {
        actorUserId: customerUserId,
        source,
      }),
    );
  }

  async changeForAdmin(
    actorUserId: string,
    input: ApprovedReservationChangeInput,
    source: AuditSource = AuditSource.REST,
  ): Promise<ReservationResponseDto> {
    return this.runChange(() =>
      this.applyChange(this.anyReservationLoader(), input, {
        actorUserId,
        source,
      }),
    );
  }

  private customerReservationLoader(customerUserId: string): ReservationLoader {
    return (id) =>
      findCustomerReservationForUpdateOrThrow(this.reservationsRepository, id, customerUserId);
  }

  private anyReservationLoader(): ReservationLoader {
    return (id) => findReservationForUpdateOrThrow(this.reservationsRepository, id);
  }

  private async runChange(
    change: () => Promise<ReservationResponseDto>,
  ): Promise<ReservationResponseDto> {
    try {
      return await change();
    } catch (error: unknown) {
      if (isExclusionViolation(error)) {
        throw new ConflictException({
          message: 'Changed dates conflict with a reservation or maintenance',
          code: 'RESERVATION_DATE_CONFLICT',
        });
      }
      throw error;
    }
  }

  @Transactional()
  private async applyChange(
    loadForUpdate: ReservationLoader,
    input: ApprovedReservationChangeInput,
    actor: { readonly actorUserId: string; readonly source: AuditSource },
  ): Promise<ReservationResponseDto> {
    const { reservation, quote } = await this.prepareChange(loadForUpdate, input);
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
    await this.auditService.record({
      actorUserId: actor.actorUserId,
      source: actor.source,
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
    return findReservationDtoOrThrow(this.reservationsRepository, reservation.id);
  }

  private async prepareChange(
    loadForUpdate: ReservationLoader,
    input: ReservationChangeInput,
  ): Promise<{ reservation: Reservation; quote: ReservationChangeQuote }> {
    // Same reservation -> vehicle lock order as pickup/return/cancellation.
    const reservation = await loadForUpdate(input.reservationId);
    const now = new Date();
    const isPickedUp = reservation.pickupAt !== null;
    this.assertChangeAllowed(reservation, input, isPickedUp, now);
    const rentalDays = validateRentalWindow(
      input.startAt,
      input.endAt,
      getBusinessTimeZone(this.config),
      rentalWindowReferenceTime(reservation, isPickedUp, now),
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

  private assertChangeAllowed(
    reservation: Reservation,
    input: ReservationChangeInput,
    isPickedUp: boolean,
    now: Date,
  ): void {
    if (
      reservation.status !== ReservationStatus.CONFIRMED ||
      reservation.returnAt !== null ||
      reservation.afterHoursReturnReportedAt != null ||
      now >= reservation.endAt ||
      (!isPickedUp && now >= reservation.startAt)
    ) {
      throw new ConflictException({
        message: 'Only future reservations or active rentals can be changed.',
        code: 'RESERVATION_CHANGE_NOT_ALLOWED',
      });
    }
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
  }

  private async assertChangeAvailability(
    vehicle: ReservationVehicleSnapshot,
    reservation: Reservation,
    input: ReservationChangeInput,
  ): Promise<void> {
    if (!vehicle.isBookable()) {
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
      totalPrice: fromMoneyCents(totalPriceCents),
    };
    const fingerprint = sha256Hex(
      JSON.stringify({
        reservationId: reservation.id,
        previousStartAt: reservation.startAt.toISOString(),
        previousEndAt: reservation.endAt.toISOString(),
        previousTotalPrice: reservation.totalPrice,
        pickupAt: reservation.pickupAt?.toISOString() ?? null,
        termsFingerprint: createReservationQuoteFingerprint(terms),
      }),
    );
    return {
      ...terms,
      fingerprint,
      reservationId: reservation.id,
      previousStartAt: reservation.startAt,
      previousEndAt: reservation.endAt,
      previousTotalPrice: reservation.totalPrice,
      priceDifference: fromMoneyCents(totalPriceCents - toMoneyCents(reservation.totalPrice)),
    };
  }
}
