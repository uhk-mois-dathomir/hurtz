import { BadRequestException, Injectable } from '@nestjs/common';

import { loadPage, type PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { AuditLogResponseDto } from '../dto/audit-log-response.dto';
import { AuditLogsQueryDto } from '../dto/audit-logs-query.dto';
import {
  AuditRepository,
  type AuditLogsFilter,
  type CreateAuditLogInput,
} from '../repositories/audit.repository';

function parseAuditLogsFilter(query: AuditLogsQueryDto): AuditLogsFilter {
  const createdFrom = query.createdFrom === undefined ? undefined : new Date(query.createdFrom);
  const createdTo = query.createdTo === undefined ? undefined : new Date(query.createdTo);
  if (createdFrom !== undefined && createdTo !== undefined && createdFrom > createdTo) {
    throw new BadRequestException('Audit end date must not precede start date');
  }
  return {
    page: query.page,
    limit: query.limit,
    includeTotal: query.includeTotal,
    actorUserId: query.actorUserId,
    source: query.source,
    action: query.action,
    entityType: query.entityType,
    entityId: query.entityId,
    createdFrom,
    createdTo,
  };
}

@Injectable()
export class AuditService {
  constructor(private readonly auditRepository: AuditRepository) {}

  async listPage(query: AuditLogsQueryDto): Promise<PaginatedResponseDto<AuditLogResponseDto>> {
    const filter = parseAuditLogsFilter(query);
    return loadPage(
      async () => (await this.auditRepository.list(filter)).map(AuditLogResponseDto.fromEntity),
      () => this.auditRepository.count(filter),
      query.page,
      query.limit,
      query.includeTotal,
    );
  }

  async list(query: AuditLogsQueryDto): Promise<AuditLogResponseDto[]> {
    const logs = await this.auditRepository.list(parseAuditLogsFilter(query));
    return logs.map(AuditLogResponseDto.fromEntity);
  }

  record(input: CreateAuditLogInput): Promise<void> {
    return this.auditRepository.create(input);
  }
}
