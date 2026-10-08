import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConfigService } from '@nestjs/config';

import { AssistantRepository } from '../../assistant/repositories/assistant.repository';
import { AssistantActionRepository } from '../../modules/approvals/repositories/pending-action.repository';
import { AuthService } from '../../modules/auth/services/auth.service';
import { ReservationsService } from '../../modules/reservations/services/reservations.service';
import { DataMaintenanceService } from '../services/data-maintenance.service';

describe('data retention cleanup', () => {
  it('invalidates expired confirmations before deleting old actions and conversations', async () => {
    const events: string[] = [];
    const now = new Date('2026-10-08T12:00:00Z');
    const service = new DataMaintenanceService(
      { cleanupExpiredSessions: async () => { events.push('sessions'); return 1; } } as AuthService,
      { expirePendingActions: async () => { events.push('expire'); return 1; },
        deleteOldResolvedActions: async (cutoff: Date) => {
          assert.equal(cutoff.toISOString(), '2026-09-08T12:00:00.000Z');
          events.push('actions'); return 1;
        } } as AssistantActionRepository,
      { deleteOldConversations: async (_cutoff: Date, limit: number) => {
        assert.equal(limit, 500);
        events.push('conversations'); return 1;
      } } as AssistantRepository,
      { getOrThrow: () => 30 } as ConfigService,
      { deleteExpiredIdempotencyKeys: async (cutoff: Date, limit: number) => {
        assert.equal(cutoff.toISOString(), '2026-09-08T12:00:00.000Z');
        assert.equal(limit, 500);
        events.push('idempotency');
        return 1;
      } } as ReservationsService,
    );
    await service.runOnce(now);
    assert.deepEqual(events, ['sessions', 'expire', 'actions', 'idempotency', 'conversations']);
  });
});
