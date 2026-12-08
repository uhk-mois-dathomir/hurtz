import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import type { Repository } from 'typeorm';

import { HandoverReport } from '../entities/handover-report.entity';

@Injectable()
export class HandoverReportsRepository {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  private get repository(): Repository<HandoverReport> {
    return this.txHost.tx.getRepository(HandoverReport);
  }

  /** At most one report per stage, so the list never needs paging. */
  findByReservationId(reservationId: string): Promise<HandoverReport[]> {
    return this.repository.find({
      select: {
        id: true,
        reservationId: true,
        stage: true,
        checklist: true,
        odometerKm: true,
        fuelPercent: true,
        conditionNotes: true,
        submittedBy: true,
        createdAt: true,
      },
      where: { reservationId },
      order: { createdAt: 'ASC' },
    });
  }

  insert(input: Omit<HandoverReport, 'id' | 'createdAt'>): Promise<HandoverReport> {
    const repository = this.repository;
    return repository.save(repository.create(input));
  }
}
