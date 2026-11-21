import { Transactional } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { getBusinessTimeZone } from '../../../common/time/time-zone';
import { amountToCents, centsToMoney } from '../../../common/validation/money';
import type { BranchResponseDto } from '../../branches/dto/branch-response.dto';
import { BranchesService } from '../../branches/services/branches.service';
import { PublicVehicleResponseDto } from '../../vehicles/dto/public-vehicle-response.dto';
import { isVehicleBookable } from '../../vehicles/entities/vehicle.entity';
import {
  VehiclesService,
  type ReservationVehicleSnapshot,
} from '../../vehicles/services/vehicles.service';
import { MAX_TOTAL_PRICE_CENTS, validateRentalWindow } from '../domain/rental-policy';
import type { ReservationQuote } from '../domain/reservation-quote';
import { createReservationQuoteFingerprint } from '../domain/reservation-quote-fingerprint';
import type { Reservation } from '../entities/reservation.entity';
import { ReservationsRepository } from '../repositories/reservations.repository';
import { VehicleBlocksRepository } from '../repositories/vehicle-blocks.repository';

export type VehicleLockStrategy = 'lock' | 'read';

export interface PrepareQuoteInput {
  readonly vehicleId: string;
  readonly startAt: Date;
  readonly endAt: Date;
  readonly rentalDays: number;
  readonly pickupBranchId?: string;
  readonly returnBranchId?: string;
  readonly lockStrategy: VehicleLockStrategy;
}

@Injectable()
export class ReservationQuoteService {
  constructor(
    private readonly reservationsRepository: ReservationsRepository,
    private readonly vehiclesService: VehiclesService,
    private readonly branchesService: BranchesService,
    private readonly vehicleBlocksRepository: VehicleBlocksRepository,
    private readonly config: ConfigService,
  ) {}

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
    return this.prepareAdvisoryQuote({
      vehicleId: input.vehicleId,
      startAt: input.startAt,
      endAt: input.endAt,
      rentalDays,
      pickupBranchId: input.pickupBranchId,
      returnBranchId: input.returnBranchId,
    });
  }

  /** A quote is advisory. Booking revalidates these rules under the vehicle lock. */
  @Transactional<TransactionalAdapterTypeOrm>({ isolationLevel: 'REPEATABLE READ' })
  private prepareAdvisoryQuote(
    input: Omit<PrepareQuoteInput, 'lockStrategy'>,
  ): Promise<ReservationQuote> {
    return this.prepareQuote({ ...input, lockStrategy: 'read' });
  }

  async prepareQuote(input: PrepareQuoteInput): Promise<ReservationQuote> {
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

  calculateReservationPriceCents(dailyRate: number, rentalDays: number): number {
    const totalPriceCents = amountToCents(dailyRate) * rentalDays;
    if (!Number.isSafeInteger(totalPriceCents) || totalPriceCents > MAX_TOTAL_PRICE_CENTS) {
      throw new BadRequestException({
        message: 'Rental price exceeds the supported maximum',
        code: 'RESERVATION_PRICE_LIMIT',
      });
    }
    return totalPriceCents;
  }

  async assertCanRemoveFromItinerary(reservation: Reservation): Promise<void> {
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
}
