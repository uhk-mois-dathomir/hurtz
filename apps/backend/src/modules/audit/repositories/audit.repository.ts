import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import type { Repository, SelectQueryBuilder } from 'typeorm';

import { AuditLog, AuditSource } from '../entities/audit-log.entity';

export interface AuditLogsFilter {
  readonly includeTotal?: boolean;
  readonly page: number;
  readonly limit: number;
  readonly actorUserId?: string;
  readonly source?: AuditSource;
  readonly action?: string;
  readonly entityType?: string;
  readonly entityId?: string;
  readonly createdFrom?: Date;
  readonly createdTo?: Date;
}

export interface CreateAuditLogInput {
  readonly actorUserId: string;
  readonly source: AuditSource;
  readonly action: string;
  readonly entityType: string;
  readonly entityId?: string;
  readonly metadata?: Record<string, unknown>;
}

@Injectable()
export class AuditRepository {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  private get repository(): Repository<AuditLog> {
    return this.txHost.tx.getRepository(AuditLog);
  }

  private buildFilteredQuery(filter: AuditLogsFilter): SelectQueryBuilder<AuditLog> {
    const query = this.repository.createQueryBuilder('audit');

    if (filter.actorUserId !== undefined) {
      query.andWhere('audit.actorUserId = :actorUserId', { actorUserId: filter.actorUserId });
    }
    if (filter.source !== undefined) {
      query.andWhere('audit.source = :source', { source: filter.source });
    }
    if (filter.action !== undefined) {
      query.andWhere('audit.action = :action', { action: filter.action });
    }
    if (filter.entityType !== undefined) {
      query.andWhere('audit.entityType = :entityType', { entityType: filter.entityType });
    }
    if (filter.entityId !== undefined) {
      query.andWhere('audit.entityId = :entityId', { entityId: filter.entityId });
    }
    if (filter.createdFrom !== undefined) {
      query.andWhere('audit.createdAt >= :createdFrom', { createdFrom: filter.createdFrom });
    }
    if (filter.createdTo !== undefined) {
      query.andWhere('audit.createdAt <= :createdTo', { createdTo: filter.createdTo });
    }
    return query;
  }

  count(filter: AuditLogsFilter): Promise<number> {
    return this.buildFilteredQuery(filter).getCount();
  }

  list(filter: AuditLogsFilter): Promise<AuditLog[]> {
    return this.buildFilteredQuery(filter)
      .orderBy('audit.createdAt', 'DESC')
      .addOrderBy('audit.id', 'DESC')
      .skip((filter.page - 1) * filter.limit)
      .take(filter.limit + (filter.includeTotal === false ? 1 : 0))
      .getMany();
  }

  async getOptions(): Promise<{ actions: string[]; entityTypes: string[] }> {
    const [actions, types] = await Promise.all([
      this.repository
        .createQueryBuilder('audit')
        .select('audit.action', 'value')
        .distinct(true)
        .orderBy('audit.action', 'ASC')
        .getRawMany<{ value: string }>(),
      this.repository
        .createQueryBuilder('audit')
        .select('audit.entityType', 'value')
        .distinct(true)
        .orderBy('audit.entityType', 'ASC')
        .getRawMany<{ value: string }>(),
    ]);
    return { actions: actions.map((row) => row.value), entityTypes: types.map((row) => row.value) };
  }

  async create(input: CreateAuditLogInput): Promise<void> {
    const repository = this.repository;
    await repository.save(
      repository.create({
        actorUserId: input.actorUserId,
        source: input.source,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        metadata: input.metadata ?? null,
      }),
    );
  }
}
