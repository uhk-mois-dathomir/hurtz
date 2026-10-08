import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConfigService } from '@nestjs/config';

import { AuthService } from '../../auth/services/auth.service';
import { ReservationsService } from '../../reservations/services/reservations.service';
import { OAuthService } from '../../oauth/services/oauth.service';
import { DataMaintenanceService } from '../services/data-maintenance.service';

describe('data retention cleanup', () => {
  it('invalidates expired confirmations before deleting old actions and conversations', async () => {
    const events: string[] = [];
    const now = new Date('2026-10-08T12:00:00Z');
    const service = new DataMaintenanceService(
      { cleanupExpiredSessions: async () => { events.push('sessions'); return 1; } } as AuthService,
      { getOrThrow: () => 30 } as ConfigService,
      { deleteExpiredIdempotencyKeys: async (cutoff: Date, limit: number) => {
        assert.equal(cutoff.toISOString(), '2026-09-08T12:00:00.000Z');
        assert.equal(limit, 500);
        events.push('idempotency');
        return 1;
      } } as ReservationsService,
      { cleanupExpired: async () => 0 } as OAuthService,
    );
    await service.runOnce(now);
    assert.deepEqual(events, ['sessions', 'idempotency']);
  });
});
