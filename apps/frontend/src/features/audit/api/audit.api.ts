import type { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import {
  AuditControllerListResponse,
  AuditControllerOptionsResponse,
} from '../../../shared/api/generated/hurtz.zod';
import type { Page } from '../../../shared/api/types';

export const auditLogPageSchema = AuditControllerListResponse;
export type AuditLog = z.infer<typeof auditLogPageSchema>['items'][number];

export interface AuditLogFilters {
  readonly page?: number;
  readonly limit?: number;
  readonly actorUserId?: string;
  readonly source?: 'REST' | 'MCP';
  readonly action?: string;
  readonly entityType?: string;
  readonly entityId?: string;
  readonly createdFrom?: string;
  readonly createdTo?: string;
}

export function getAuditLogs(filters: AuditLogFilters): Promise<Page<AuditLog>> {
  const params = new URLSearchParams();
  params.set('includeTotal', 'false');
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') params.set(key, String(value));
  }
  const suffix = params.size === 0 ? '' : `?${params.toString()}`;
  return apiFetch(`/api/admin/audit${suffix}`, auditLogPageSchema);
}

export function getAuditOptions() {
  return apiFetch('/api/admin/audit/options', AuditControllerOptionsResponse);
}
