import { AuthService } from '../../auth/services/auth.service';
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
  constructor(
    private readonly auditRepository: AuditRepository,
    private readonly auth: AuthService,
  ) {}

  async listPage(query: AuditLogsQueryDto): Promise<PaginatedResponseDto<AuditLogResponseDto>> {
    const filter = parseAuditLogsFilter(query);
    return loadPage(
      async () => {
        const logs = await this.auditRepository.list(filter);
        const actors = new Map(
          (await this.auth.getUserIdentities([...new Set(logs.map((log) => log.actorUserId))])).map(
            (user) => [user.id, user],
          ),
        );
        return logs.map((log) => ({
          ...AuditLogResponseDto.fromEntity(log),
          actorName: actors.get(log.actorUserId)?.fullName ?? null,
          actorEmail: actors.get(log.actorUserId)?.email ?? null,
        }));
      },
      () => this.auditRepository.count(filter),
      query.page,
      query.limit,
      query.includeTotal,
    );
  }

  getOptions(): Promise<{ actions: string[]; entityTypes: string[] }> {
    return this.auditRepository.getOptions();
  }

  record(input: CreateAuditLogInput): Promise<void> {
    return this.auditRepository.create(input);
  }
}
