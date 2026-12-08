import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { TransactionHost } from '@nestjs-cls/transactional';
import { Test } from '@nestjs/testing';
import { DataSource, EntityManager } from 'typeorm';

import { createTestTransactionHost } from '../../../common/testing/transaction-host';
import { AuditService } from '../../audit/services/audit.service';
import {
  findOpenHandoverStages,
  HANDOVER_REPORT_WINDOW_HOURS,
} from '../domain/handover-report-policy';
import type { SubmitHandoverReportDto } from '../dto/handover-report.dto';
import { VehicleInspectionItem } from '../dto/vehicle-handover.dto';
import { HandoverReport, HandoverStage } from '../entities/handover-report.entity';
import { Reservation, ReservationStatus } from '../entities/reservation.entity';
import { HandoverReportsRepository } from '../repositories/handover-reports.repository';
import { ReservationsRepository } from '../repositories/reservations.repository';
import { HandoverReportsService } from '../services/handover-reports.service';

const HOUR_MS = 60 * 60 * 1000;
const ALL_ITEMS = Object.values(VehicleInspectionItem);

function hoursAgo(hours: number): Date {
  return new Date(Date.now() - hours * HOUR_MS);
}

function hasCode(code: string): (error: unknown) => boolean {
  return (error) =>
    (error instanceof ConflictException || error instanceof BadRequestException) &&
    (error.getResponse() as { code?: string }).code === code;
}

interface FixtureOptions {
  readonly status?: ReservationStatus;
  readonly pickupAt?: Date | null;
  readonly returnAt?: Date | null;
}

async function fixture(options: FixtureOptions = {}) {
  const reservation = Object.assign(new Reservation(), {
    id: 'booking',
    customerUserId: 'customer',
    status: options.status ?? ReservationStatus.CONFIRMED,
    pickupAt: options.pickupAt === undefined ? hoursAgo(1) : options.pickupAt,
    pickupOdometerKm: 1000,
    returnAt: options.returnAt ?? null,
  });
  const stored: HandoverReport[] = [];
  const audits: { action: string; actorUserId: string }[] = [];
  const manager = new EntityManager(new DataSource({ type: 'postgres' }));
  const module = await Test.createTestingModule({
    providers: [
      HandoverReportsService,
      {
        provide: TransactionHost,
        useValue: createTestTransactionHost({
          transaction: (run: (manager: EntityManager) => Promise<unknown>) => run(manager),
        }),
      },
      {
        provide: ReservationsRepository,
        useValue: {
          findById: async () => reservation,
          findByIdForUpdate: async () => reservation,
        },
      },
      {
        provide: HandoverReportsRepository,
        useValue: {
          findByReservationId: async () => stored,
          insert: async (input: Omit<HandoverReport, 'id' | 'createdAt'>) => {
            const report = Object.assign(new HandoverReport(), input, {
              id: `report-${stored.length + 1}`,
              createdAt: new Date(),
            });
            stored.push(report);
            return report;
          },
        },
      },
      {
        provide: AuditService,
        useValue: {
          record: async (entry: { action: string; actorUserId: string }) => {
            audits.push(entry);
          },
        },
      },
    ],
  }).compile();
  return { service: module.get(HandoverReportsService), stored, audits };
}

function report(overrides: Partial<SubmitHandoverReportDto> = {}): SubmitHandoverReportDto {
  return { stage: HandoverStage.PICKUP, odometerKm: 1000, checklist: ALL_ITEMS, ...overrides };
}

describe('hand-over report window', () => {
  const now = new Date('2026-12-08T12:00:00Z');
  const at = (hoursBefore: number) => new Date(now.getTime() - hoursBefore * HOUR_MS);

  it('opens nothing before the vehicle is handed over', () => {
    const booking = { status: ReservationStatus.CONFIRMED, pickupAt: null, returnAt: null };
    assert.deepEqual(findOpenHandoverStages(booking, [], now), []);
  });

  it('opens both reports during the rental and closes the pick-up report after a day', () => {
    const fresh = { status: ReservationStatus.CONFIRMED, pickupAt: at(2), returnAt: null };
    assert.deepEqual(findOpenHandoverStages(fresh, [], now), ['PICKUP', 'RETURN']);
    assert.deepEqual(findOpenHandoverStages(fresh, [HandoverStage.PICKUP], now), ['RETURN']);
    const older = { ...fresh, pickupAt: at(HANDOVER_REPORT_WINDOW_HOURS + 1) };
    assert.deepEqual(findOpenHandoverStages(older, [], now), ['RETURN']);
  });

  it('keeps the return report open for a day after staff checked the car in', () => {
    const returned = { status: ReservationStatus.COMPLETED, pickupAt: at(100), returnAt: at(3) };
    assert.deepEqual(findOpenHandoverStages(returned, [], now), ['RETURN']);
    const longAgo = { ...returned, returnAt: at(HANDOVER_REPORT_WINDOW_HOURS + 1) };
    assert.deepEqual(findOpenHandoverStages(longAgo, [], now), []);
  });
});

describe('HandoverReportsService', () => {
  it('stores the customer report, audits it and lists it back', async () => {
    const { service, stored, audits } = await fixture();
    const created = await service.submit(
      'booking',
      'customer',
      report({ fuelPercent: 80, conditionNotes: '  Clean car  ' }),
    );
    assert.equal(created.stage, HandoverStage.PICKUP);
    assert.equal(created.conditionNotes, 'Clean car');
    assert.equal(stored[0]?.submittedBy, 'customer');
    assert.deepEqual(audits, [
      {
        actorUserId: 'customer',
        source: 'REST',
        action: 'submit_handover_report',
        entityType: 'reservation',
        entityId: 'booking',
        metadata: {
          reportId: 'report-1',
          stage: 'PICKUP',
          odometerKm: 1000,
          fuelPercent: 80,
          checklist: ALL_ITEMS,
        },
      },
    ]);
    const listed = await service.listForCustomer('booking', 'customer');
    assert.equal(listed.reports.length, 1);
    assert.deepEqual(listed.openStages, ['RETURN']);
  });

  it('requires a description for every inspection item left unticked', async () => {
    const { service, stored } = await fixture();
    const damaged = report({ checklist: [VehicleInspectionItem.INTERIOR_CLEAN] });
    await assert.rejects(
      service.submit('booking', 'customer', { ...damaged, conditionNotes: '   ' }),
      hasCode('HANDOVER_REPORT_NOTES_REQUIRED'),
    );
    await service.submit('booking', 'customer', {
      ...damaged,
      conditionNotes: 'Scratch on the left rear door',
    });
    assert.equal(stored.length, 1);
  });

  it('accepts one report per hand-over', async () => {
    const { service } = await fixture();
    await service.submit('booking', 'customer', report());
    await assert.rejects(
      service.submit('booking', 'customer', report()),
      hasCode('HANDOVER_REPORT_ALREADY_SUBMITTED'),
    );
    await service.submit('booking', 'customer', report({ stage: HandoverStage.RETURN }));
  });

  it('refuses reports before pick-up and after the reporting window', async () => {
    const waiting = await fixture({ pickupAt: null });
    await assert.rejects(
      waiting.service.submit('booking', 'customer', report()),
      hasCode('HANDOVER_REPORT_REQUIRES_PICKUP'),
    );
    const late = await fixture({ pickupAt: hoursAgo(HANDOVER_REPORT_WINDOW_HOURS + 1) });
    await assert.rejects(
      late.service.submit('booking', 'customer', report()),
      hasCode('HANDOVER_REPORT_WINDOW_CLOSED'),
    );
    const closed = await fixture({
      status: ReservationStatus.COMPLETED,
      pickupAt: hoursAgo(200),
      returnAt: hoursAgo(HANDOVER_REPORT_WINDOW_HOURS + 1),
    });
    await assert.rejects(
      closed.service.submit('booking', 'customer', report({ stage: HandoverStage.RETURN })),
      hasCode('HANDOVER_REPORT_WINDOW_CLOSED'),
    );
  });

  it('never exposes or accepts reports for a foreign booking', async () => {
    const { service, stored } = await fixture();
    await assert.rejects(service.listForCustomer('booking', 'stranger'), NotFoundException);
    await assert.rejects(service.submit('booking', 'stranger', report()), NotFoundException);
    assert.equal(stored.length, 0);
    assert.deepEqual((await service.listForAdmin('booking')).reports, []);
  });
});
