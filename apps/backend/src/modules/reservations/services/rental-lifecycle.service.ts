import { Transactional } from '@nestjs-cls/transactional';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';

import {
  DEFAULT_BUSINESS_TIME_ZONE,
  getLocalDate,
  getLocalDayBounds,
} from '../../../common/time/time-zone';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import type { BranchResponseDto } from '../../branches/dto/branch-response.dto';
import { BranchesService } from '../../branches/services/branches.service';
import { DriverReadinessResponseDto } from '../../customers/dto/driver-readiness.dto';
import { CustomersService } from '../../customers/services/customers.service';
import { VehicleStatus } from '../../vehicles/entities/vehicle.entity';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import {
  findReservationDtoOrThrow,
  findReservationForUpdateOrThrow,
  findReservationOrThrow,
  recordOptionalAdminAudit,
} from '../domain/reservation-helpers';
import {
  PickupBlockerCode,
  PickupReadinessCheckDto,
  PickupReadinessResponseDto,
} from '../dto/pickup-readiness-response.dto';
import { PickupReservationDto } from '../dto/pickup-reservation.dto';
import { ReservationResponseDto } from '../dto/reservation-response.dto';
import { ReturnReservationDto } from '../dto/return-reservation.dto';
import { ReservationStatus, type Reservation } from '../entities/reservation.entity';
import { ReservationsRepository } from '../repositories/reservations.repository';
import { VehicleBlocksRepository } from '../repositories/vehicle-blocks.repository';
import { ReservationQuoteService } from './reservation-quote.service';

function extractErrorCode(error: unknown): string | null {
  if (error instanceof ConflictException || error instanceof BadRequestException) {
    const response = error.getResponse();
    if (
      typeof response === 'object' &&
      response !== null &&
      'code' in response &&
      typeof response.code === 'string'
    ) {
      return response.code;
    }
  }
  return null;
}

@Injectable()
export class RentalLifecycleService {
  constructor(
    private readonly reservationsRepository: ReservationsRepository,
    private readonly vehiclesService: VehiclesService,
    private readonly branchesService: BranchesService,
    private readonly vehicleBlocksRepository: VehicleBlocksRepository,
    private readonly customers: CustomersService,
    private readonly quoteService: ReservationQuoteService,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Authoritative server-side pre-handover readiness check mirroring pickupForAdmin.
   * Payment status is returned as informative context and never blocks pickup.
   */
  async getPickupReadiness(id: string): Promise<PickupReadinessResponseDto> {
    const reservation = await findReservationOrThrow(this.reservationsRepository, id);
    const dto = ReservationResponseDto.fromEntity(reservation);
    const now = new Date();
    const checks: PickupReadinessCheckDto[] = [];

    // 1. Reservation status
    const isConfirmedAndUncollected =
      reservation.status === ReservationStatus.CONFIRMED && reservation.pickupAt === null;
    checks.push({
      code: PickupBlockerCode.RESERVATION_STATUS,
      isOk: isConfirmedAndUncollected,
      reasonCode: isConfirmedAndUncollected
        ? null
        : reservation.pickupAt !== null
          ? 'PICKUP_ALREADY_COMPLETED'
          : 'PICKUP_REQUIRES_CONFIRMED_RESERVATION',
      detail: null,
    });

    // 2. Pickup branch opening hours & time zone (needed to evaluate the pickup calendar day)
    const { branch: pickupBranch, check: branchCheck } = await this.evaluateBranchOpenCheck(
      reservation.pickupBranchId,
      now,
    );
    const pickupTimeZone = pickupBranch?.timeZone ?? DEFAULT_BUSINESS_TIME_ZONE;

    // 3. Pickup time window & early-pickup conflicts
    const windowCheck = await this.evaluatePickupWindowCheck(reservation, now, pickupTimeZone);
    checks.push(windowCheck);
    checks.push(branchCheck);

    // 4. Vehicle availability & branch
    const vehicleCheck = this.evaluateVehicleCheck(reservation);
    checks.push(vehicleCheck);

    // 5. Driver profile readiness across [now, reservation.endAt] (or [startAt, endAt] if after endAt)
    const readinessStart = now.getTime() <= reservation.endAt.getTime() ? now : reservation.startAt;
    let driverReadiness: DriverReadinessResponseDto | null = null;
    let isDriverReady = false;
    let driverReasonCode: string | null = null;
    if (reservation.customerUserId === null) {
      driverReasonCode = 'CUSTOMER_ACCOUNT_REQUIRED_FOR_PICKUP';
    } else {
      try {
        const evaluated = await this.customers.getDriverReadiness(
          reservation.customerUserId,
          readinessStart,
          reservation.endAt,
        );
        driverReadiness = DriverReadinessResponseDto.fromReadiness(evaluated);
        isDriverReady = evaluated.isReady;
        driverReasonCode = isDriverReady ? null : 'CUSTOMER_DRIVER_NOT_READY';
      } catch (error: unknown) {
        driverReasonCode = extractErrorCode(error) ?? 'CUSTOMER_NOT_FOUND';
      }
    }
    checks.push({
      code: PickupBlockerCode.DRIVER_PROFILE,
      isOk: isDriverReady,
      reasonCode: driverReasonCode,
      detail: null,
    });

    return {
      canPickup: checks.every((check) => check.isOk),
      checks,
      driverReadiness,
      payment: {
        isPaid: dto.balance.remainingAmount === 0,
        remainingAmount: dto.balance.remainingAmount,
        currency: dto.currency,
        paymentStatus: dto.balance.paymentStatus,
      },
    };
  }

  @Transactional()
  async pickupForAdmin(
    id: string,
    dto: PickupReservationDto,
    actorUserId?: string,
    source: AuditSource = AuditSource.REST,
  ): Promise<ReservationResponseDto> {
    const reservation = await findReservationForUpdateOrThrow(this.reservationsRepository, id);
    const now = new Date();
    this.assertPickupEligibleStatus(reservation);
    const pickupBranch = await this.branchesService.getActiveById(reservation.pickupBranchId);
    const pickupTimeZone = pickupBranch.timeZone ?? DEFAULT_BUSINESS_TIME_ZONE;
    await this.assertPickupWindowAllowed(reservation, now, pickupTimeZone);
    this.branchesService.assertOpenAt(pickupBranch, now);
    await this.customers.assertCanDrive(reservation.customerUserId, now, reservation.endAt);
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
    await recordOptionalAdminAudit(
      this.auditService,
      actorUserId,
      'pickup_reservation',
      'reservation',
      reservation.id,
      {
        vehicleId: reservation.vehicleId,
        odometerKm: dto.odometerKm,
        fuelPercent: dto.fuelPercent ?? null,
        documentsVerified: dto.documentsVerified,
        inspectionChecklist: dto.inspectionChecklist ?? [],
        plannedStartAt: reservation.startAt.toISOString(),
        actualPickupAt: now.toISOString(),
      },
      source,
    );

    return findReservationDtoOrThrow(this.reservationsRepository, id);
  }

  @Transactional()
  async returnForAdmin(
    id: string,
    dto: ReturnReservationDto,
    actorUserId?: string,
    source: AuditSource = AuditSource.REST,
  ): Promise<ReservationResponseDto> {
    const reservation = await findReservationForUpdateOrThrow(this.reservationsRepository, id);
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
    await recordOptionalAdminAudit(
      this.auditService,
      actorUserId,
      'return_reservation',
      'reservation',
      reservation.id,
      {
        vehicleId: reservation.vehicleId,
        odometerKm: dto.odometerKm,
        fuelPercent: dto.fuelPercent ?? null,
        inspectionChecklist: dto.inspectionChecklist ?? [],
      },
      source,
    );

    return findReservationDtoOrThrow(this.reservationsRepository, id);
  }

  @Transactional()
  async markNoShowForAdmin(
    id: string,
    actorUserId?: string,
    source: AuditSource = AuditSource.REST,
  ): Promise<ReservationResponseDto> {
    const reservation = await findReservationForUpdateOrThrow(this.reservationsRepository, id);
    if (reservation.status === ReservationStatus.NO_SHOW) {
      return findReservationDtoOrThrow(this.reservationsRepository, id);
    }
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
    await this.quoteService.assertCanRemoveFromItinerary(reservation);
    reservation.status = ReservationStatus.NO_SHOW;
    await this.reservationsRepository.save(reservation);
    await recordOptionalAdminAudit(
      this.auditService,
      actorUserId,
      'mark_reservation_no_show',
      'reservation',
      reservation.id,
      { vehicleId: reservation.vehicleId },
      source,
    );
    return findReservationDtoOrThrow(this.reservationsRepository, id);
  }

  private async evaluatePickupWindowCheck(
    reservation: Reservation,
    now: Date,
    timeZone: string,
  ): Promise<PickupReadinessCheckDto> {
    if (now.getTime() >= reservation.endAt.getTime()) {
      return {
        code: PickupBlockerCode.PICKUP_WINDOW,
        isOk: false,
        reasonCode: 'PICKUP_AFTER_RENTAL_END',
        detail: reservation.endAt.toISOString(),
      };
    }
    const { start: pickupDayStart, end: pickupDayEnd } = getLocalDayBounds(
      reservation.startAt,
      timeZone,
    );
    const scheduledPickupDate = getLocalDate(reservation.startAt, timeZone);
    if (now.getTime() < pickupDayStart.getTime()) {
      return {
        code: PickupBlockerCode.PICKUP_WINDOW,
        isOk: false,
        reasonCode: 'PICKUP_TOO_EARLY',
        detail: scheduledPickupDate,
      };
    }
    if (now.getTime() >= pickupDayEnd.getTime()) {
      return {
        code: PickupBlockerCode.PICKUP_WINDOW,
        isOk: false,
        reasonCode: 'PICKUP_TOO_LATE',
        detail: scheduledPickupDate,
      };
    }
    if (now.getTime() < reservation.startAt.getTime()) {
      if (
        await this.reservationsRepository.hasOverlap(
          reservation.vehicleId,
          now,
          reservation.startAt,
          reservation.id,
        )
      ) {
        return {
          code: PickupBlockerCode.PICKUP_WINDOW,
          isOk: false,
          reasonCode: 'PICKUP_EARLY_RESERVATION_CONFLICT',
          detail: null,
        };
      }
      if (
        await this.vehicleBlocksRepository.hasOverlap(
          reservation.vehicleId,
          now,
          reservation.startAt,
        )
      ) {
        return {
          code: PickupBlockerCode.PICKUP_WINDOW,
          isOk: false,
          reasonCode: 'PICKUP_EARLY_MAINTENANCE_CONFLICT',
          detail: null,
        };
      }
    }
    return {
      code: PickupBlockerCode.PICKUP_WINDOW,
      isOk: true,
      reasonCode: null,
      detail: null,
    };
  }

  private async evaluateBranchOpenCheck(
    pickupBranchId: string,
    now: Date,
  ): Promise<{
    readonly branch: BranchResponseDto | null;
    readonly check: PickupReadinessCheckDto;
  }> {
    let branch: BranchResponseDto | null = null;
    try {
      branch = await this.branchesService.getActiveById(pickupBranchId);
      this.branchesService.assertOpenAt(branch, now);
      return {
        branch,
        check: {
          code: PickupBlockerCode.BRANCH_OPEN,
          isOk: true,
          reasonCode: null,
          detail: branch.name,
        },
      };
    } catch (error: unknown) {
      return {
        branch,
        check: {
          code: PickupBlockerCode.BRANCH_OPEN,
          isOk: false,
          reasonCode: extractErrorCode(error) ?? 'BRANCH_CLOSED',
          detail: error instanceof Error ? error.message : null,
        },
      };
    }
  }

  private evaluateVehicleCheck(reservation: Reservation): PickupReadinessCheckDto {
    const vehicle = reservation.vehicle;
    if (vehicle.status !== VehicleStatus.AVAILABLE) {
      return {
        code: PickupBlockerCode.VEHICLE_AVAILABLE,
        isOk: false,
        reasonCode: 'VEHICLE_NOT_AVAILABLE',
        detail: vehicle.status,
      };
    }
    if (vehicle.branchId !== reservation.pickupBranchId) {
      return {
        code: PickupBlockerCode.VEHICLE_AVAILABLE,
        isOk: false,
        reasonCode: 'VEHICLE_AT_OTHER_BRANCH',
        detail: vehicle.branchName,
      };
    }
    return {
      code: PickupBlockerCode.VEHICLE_AVAILABLE,
      isOk: true,
      reasonCode: null,
      detail: vehicle.status,
    };
  }

  private assertPickupEligibleStatus(reservation: Reservation): void {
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
  }

  private async assertPickupWindowAllowed(
    reservation: Reservation,
    now: Date,
    timeZone: string,
  ): Promise<void> {
    if (now.getTime() >= reservation.endAt.getTime()) {
      throw new ConflictException({
        message: 'Pickup is not possible after the scheduled rental end.',
        code: 'PICKUP_AFTER_RENTAL_END',
      });
    }
    const { start: pickupDayStart, end: pickupDayEnd } = getLocalDayBounds(
      reservation.startAt,
      timeZone,
    );
    const scheduledPickupDate = getLocalDate(reservation.startAt, timeZone);
    if (now.getTime() < pickupDayStart.getTime()) {
      throw new ConflictException({
        message: `Vehicle pickup is only allowed on the scheduled start day (${scheduledPickupDate}). Reschedule the reservation first.`,
        code: 'PICKUP_TOO_EARLY',
        params: {
          scheduledPickupDate,
          plannedStartAt: reservation.startAt.toISOString(),
        },
      });
    }
    if (now.getTime() >= pickupDayEnd.getTime()) {
      throw new ConflictException({
        message: `Scheduled pick-up day (${scheduledPickupDate}) has passed. Mark the reservation as no-show or cancel it and create a new reservation.`,
        code: 'PICKUP_TOO_LATE',
        params: {
          scheduledPickupDate,
          plannedStartAt: reservation.startAt.toISOString(),
        },
      });
    }
    if (now.getTime() < reservation.startAt.getTime()) {
      await this.assertEarlyPickupConflicts(reservation, now);
    }
  }

  private async assertEarlyPickupConflicts(reservation: Reservation, now: Date): Promise<void> {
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
}
