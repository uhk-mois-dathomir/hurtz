import { Transactional } from '@nestjs-cls/transactional';
import { ConflictException, Injectable } from '@nestjs/common';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { BranchResponseDto } from '../../branches/dto/branch-response.dto';
import { BranchesService } from '../../branches/services/branches.service';
import {
  findCustomerReservationForUpdateOrThrow,
  findCustomerReservationOrThrow,
  findReservationDtoOrThrow,
} from '../domain/reservation-helpers';
import { ReportAfterHoursReturnDto } from '../dto/report-after-hours-return.dto';
import { ReservationResponseDto } from '../dto/reservation-response.dto';
import { ReservationStatus } from '../entities/reservation.entity';
import { ReservationsRepository } from '../repositories/reservations.repository';

@Injectable()
export class AfterHoursReturnsService {
  constructor(
    private readonly reservations: ReservationsRepository,
    private readonly branches: BranchesService,
    private readonly audit: AuditService,
  ) {}

  async getReturnBranch(id: string, userId: string): Promise<BranchResponseDto> {
    const reservation = await findCustomerReservationOrThrow(this.reservations, id, userId);
    return this.branches.getPublicById(reservation.returnBranchId);
  }

  /** A customer report never completes the rental or releases the car for booking. */
  @Transactional()
  async report(
    id: string,
    userId: string,
    input: ReportAfterHoursReturnDto,
    source: AuditSource = AuditSource.REST,
  ): Promise<ReservationResponseDto> {
    const reservation = await findCustomerReservationForUpdateOrThrow(
      this.reservations,
      id,
      userId,
    );
    if (reservation.afterHoursReturnReportedAt != null)
      return findReservationDtoOrThrow(this.reservations, id);
    if (
      reservation.status !== ReservationStatus.CONFIRMED ||
      reservation.pickupAt === null ||
      reservation.returnAt !== null
    ) {
      throw new ConflictException({
        code: 'DROPOFF_REQUIRES_ACTIVE_RENTAL',
        message: 'Only a picked-up active rental can be reported as dropped off.',
      });
    }
    // Existing rentals retain access to return instructions even if the branch is deactivated.
    const branch = await this.branches.getPublicById(reservation.returnBranchId);
    const instructions = branch.afterHoursReturnInstructions;
    if (!instructions)
      throw new ConflictException({
        code: 'DROPOFF_NOT_ENABLED',
        message: 'After-hours key drop is not enabled at the return branch.',
      });
    reservation.afterHoursReturnReportedAt = new Date();
    reservation.afterHoursReturnNotes = input.notes?.trim() || null;
    reservation.afterHoursReturnInstructionsSnapshot = instructions;
    await this.reservations.save(reservation);
    await this.audit.record({
      actorUserId: userId,
      source,
      action: 'report_after_hours_return',
      entityType: 'reservation',
      entityId: id,
      metadata: {
        reportedAt: reservation.afterHoursReturnReportedAt.toISOString(),
        returnBranchId: reservation.returnBranchId,
      },
    });
    return findReservationDtoOrThrow(this.reservations, id);
  }
}
