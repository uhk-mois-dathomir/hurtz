import { Transactional } from '@nestjs-cls/transactional';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';

import { AuditService } from '../../audit/services/audit.service';
import { BranchesService } from '../../branches/services/branches.service';
import { CustomersService } from '../../customers/services/customers.service';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import {
  findReservationDtoOrThrow,
  findReservationForUpdateOrThrow,
  recordOptionalAdminAudit,
} from '../domain/reservation-helpers';
import { PickupReservationDto } from '../dto/pickup-reservation.dto';
import { ReservationResponseDto } from '../dto/reservation-response.dto';
import { ReturnReservationDto } from '../dto/return-reservation.dto';
import { ReservationStatus, type Reservation } from '../entities/reservation.entity';
import { ReservationsRepository } from '../repositories/reservations.repository';
import { VehicleBlocksRepository } from '../repositories/vehicle-blocks.repository';
import { ReservationQuoteService } from './reservation-quote.service';

const MAX_EARLY_PICKUP_HOURS = 12;
const MAX_EARLY_PICKUP_MS = MAX_EARLY_PICKUP_HOURS * 60 * 60 * 1000;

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

  @Transactional()
  async pickupForAdmin(
    id: string,
    dto: PickupReservationDto,
    actorUserId?: string,
  ): Promise<ReservationResponseDto> {
    const reservation = await findReservationForUpdateOrThrow(this.reservationsRepository, id);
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
    );

    return findReservationDtoOrThrow(this.reservationsRepository, id);
  }

  @Transactional()
  async returnForAdmin(
    id: string,
    dto: ReturnReservationDto,
    actorUserId?: string,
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
    );

    return findReservationDtoOrThrow(this.reservationsRepository, id);
  }

  @Transactional()
  async markNoShowForAdmin(id: string, actorUserId?: string): Promise<ReservationResponseDto> {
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
    );
    return findReservationDtoOrThrow(this.reservationsRepository, id);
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
}
