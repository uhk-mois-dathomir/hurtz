import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';

import { AuditLog, AuditSource } from '../entities/audit-log.entity';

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
