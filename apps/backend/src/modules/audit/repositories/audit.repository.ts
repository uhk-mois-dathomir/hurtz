import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';

import { AuditLog, AuditSource } from '../entities/audit-log.entity';

export interface AuditLogsFilter {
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
  constructor(
    @InjectRepository(AuditLog)
    private readonly repository: Repository<AuditLog>,
  ) {}

  count(filter: AuditLogsFilter): Promise<number> {
    const query = this.repository.createQueryBuilder('audit')
      ;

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
    return query.getCount();
  }

  list(filter: AuditLogsFilter): Promise<AuditLog[]> {
    const query = this.repository.createQueryBuilder('audit')
      .orderBy('audit.createdAt', 'DESC')
      .addOrderBy('audit.id', 'DESC')
      .skip((filter.page - 1) * filter.limit)
      .take(filter.limit);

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
    return query.getMany();
  }

  async create(input: CreateAuditLogInput, manager?: EntityManager): Promise<void> {
    const repository = manager?.getRepository(AuditLog) ?? this.repository;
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
