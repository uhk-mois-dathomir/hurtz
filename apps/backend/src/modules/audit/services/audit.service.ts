import { PaginatedResponseDto, toPage } from '../../../common/dto/paginated-response.dto';
import { BadRequestException, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import { AuditLogResponseDto } from '../dto/audit-log-response.dto';
import { AuditLogsQueryDto } from '../dto/audit-logs-query.dto';
import { AuditRepository, type CreateAuditLogInput } from '../repositories/audit.repository';

@Injectable()
export class AuditService {
  constructor(private readonly auditRepository: AuditRepository) {}

  async listPage(query: AuditLogsQueryDto): Promise<PaginatedResponseDto<AuditLogResponseDto>> {
    const [items, total] = await Promise.all([
      this.list(query),
      this.auditRepository.count({
        page: query.page,
        limit: query.limit,
        actorUserId: query.actorUserId,
        source: query.source,
        action: query.action,
        entityType: query.entityType,
        entityId: query.entityId,
        createdFrom: query.createdFrom === undefined ? undefined : new Date(query.createdFrom),
        createdTo: query.createdTo === undefined ? undefined : new Date(query.createdTo),
      }),
    ]);
    return toPage(items, total, query.page, query.limit);
  }

  async list(query: AuditLogsQueryDto): Promise<AuditLogResponseDto[]> {
    const createdFrom = query.createdFrom === undefined ? undefined : new Date(query.createdFrom);
    const createdTo = query.createdTo === undefined ? undefined : new Date(query.createdTo);
    if (createdFrom !== undefined && createdTo !== undefined && createdFrom > createdTo) {
      throw new BadRequestException('Audit end date must not precede start date');
    }
    const logs = await this.auditRepository.list({
      page: query.page,
      limit: query.limit,
      actorUserId: query.actorUserId,
      source: query.source,
      action: query.action,
      entityType: query.entityType,
      entityId: query.entityId,
      createdFrom,
      createdTo,
    });
    return logs.map(AuditLogResponseDto.fromEntity);
  }

  record(input: CreateAuditLogInput, manager?: EntityManager): Promise<void> {
    return this.auditRepository.create(input, manager);
  }
}
