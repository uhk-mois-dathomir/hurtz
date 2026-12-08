import { Transactional } from '@nestjs-cls/transactional';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';

import { isUniqueViolation } from '../../../common/database/postgres-errors';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import {
  findOpenHandoverStages,
  HANDOVER_REPORT_WINDOW_HOURS,
  isHandoverDescriptionMissing,
  isHandoverStageOpen,
} from '../domain/handover-report-policy';
import {
  findCustomerReservationForUpdateOrThrow,
  findCustomerReservationOrThrow,
  findReservationOrThrow,
} from '../domain/reservation-helpers';
import {
  HandoverReportResponseDto,
  HandoverReportsResponseDto,
  SubmitHandoverReportDto,
} from '../dto/handover-report.dto';
import type { HandoverReport } from '../entities/handover-report.entity';
import type { Reservation } from '../entities/reservation.entity';
import { HandoverReportsRepository } from '../repositories/handover-reports.repository';
import { ReservationsRepository } from '../repositories/reservations.repository';

function alreadySubmittedException(): ConflictException {
  return new ConflictException({
    message: 'This hand-over has already been reported.',
    code: 'HANDOVER_REPORT_ALREADY_SUBMITTED',
  });
}

/** Customer-written hand-over reports: a checklist, readings and notes kept beside the staff record. */
@Injectable()
export class HandoverReportsService {
  constructor(
    private readonly reservations: ReservationsRepository,
    private readonly reports: HandoverReportsRepository,
    private readonly audit: AuditService,
  ) {}

  async listForCustomer(id: string, userId: string): Promise<HandoverReportsResponseDto> {
    const reservation = await findCustomerReservationOrThrow(this.reservations, id, userId);
    return this.describe(reservation, await this.reports.findByReservationId(id));
  }

  async listForAdmin(id: string): Promise<HandoverReportsResponseDto> {
    const reservation = await findReservationOrThrow(this.reservations, id);
    return this.describe(reservation, await this.reports.findByReservationId(id));
  }

  async submit(
    id: string,
    userId: string,
    input: SubmitHandoverReportDto,
    source: AuditSource = AuditSource.REST,
  ): Promise<HandoverReportResponseDto> {
    try {
      return await this.insertReport(id, userId, input, source);
    } catch (error: unknown) {
      if (isUniqueViolation(error)) throw alreadySubmittedException();
      throw error;
    }
  }

  /** A report is evidence: it never completes the rental and never touches the vehicle. */
  @Transactional()
  private async insertReport(
    id: string,
    userId: string,
    input: SubmitHandoverReportDto,
    source: AuditSource,
  ): Promise<HandoverReportResponseDto> {
    // The row lock makes two submissions of the same stage run one after the other.
    const reservation = await findCustomerReservationForUpdateOrThrow(
      this.reservations,
      id,
      userId,
    );
    const submitted = await this.reports.findByReservationId(id);
    if (submitted.some((report) => report.stage === input.stage)) {
      throw alreadySubmittedException();
    }
    this.assertStageOpen(reservation, input);
    const conditionNotes = input.conditionNotes?.trim() || null;
    if (isHandoverDescriptionMissing(input.checklist, conditionNotes)) {
      throw new BadRequestException({
        message: 'Describe what you found for every inspection item left unticked.',
        code: 'HANDOVER_REPORT_NOTES_REQUIRED',
      });
    }
    const report = await this.reports.insert({
      reservationId: id,
      stage: input.stage,
      checklist: input.checklist,
      odometerKm: input.odometerKm,
      fuelPercent: input.fuelPercent ?? null,
      conditionNotes,
      submittedBy: userId,
    });
    await this.audit.record({
      actorUserId: userId,
      source,
      action: 'submit_handover_report',
      entityType: 'reservation',
      entityId: id,
      metadata: {
        reportId: report.id,
        stage: report.stage,
        odometerKm: report.odometerKm,
        fuelPercent: report.fuelPercent,
        checklist: report.checklist,
      },
    });
    return HandoverReportResponseDto.fromEntity(report);
  }

  private assertStageOpen(reservation: Reservation, input: SubmitHandoverReportDto): void {
    if (reservation.pickupAt === null) {
      throw new ConflictException({
        message: 'The vehicle has not been handed over yet.',
        code: 'HANDOVER_REPORT_REQUIRES_PICKUP',
      });
    }
    if (isHandoverStageOpen(reservation, input.stage, new Date())) return;
    throw new ConflictException({
      message: `A hand-over can be reported within ${HANDOVER_REPORT_WINDOW_HOURS} hours of it taking place.`,
      code: 'HANDOVER_REPORT_WINDOW_CLOSED',
      params: { windowHours: HANDOVER_REPORT_WINDOW_HOURS },
    });
  }

  private describe(
    reservation: Reservation,
    reports: readonly HandoverReport[],
  ): HandoverReportsResponseDto {
    return {
      reports: reports.map(HandoverReportResponseDto.fromEntity),
      openStages: findOpenHandoverStages(
        reservation,
        reports.map((report) => report.stage),
        new Date(),
      ),
    };
  }
}
