import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConfigService } from '@nestjs/config';

import type { AuthService } from '../../auth/services/auth.service';
import type { ReservationsService } from '../../reservations/services/reservations.service';
import type { OAuthService } from '../../oauth/services/oauth.service';
import { DataMaintenanceService } from '../services/data-maintenance.service';

describe('data retention cleanup', () => {
  it('cleans expired sessions, OAuth grants and reservation retry keys', async () => {
    const events: string[] = [];
    const now = new Date('2026-10-08T12:00:00Z');
    const service = new DataMaintenanceService(
      {
        cleanupExpiredSessions: async () => {
          events.push('sessions');
          return 1;
        },
      } as AuthService,
      new ConfigService({ DATA_RETENTION_DAYS: 30 }),
      {
        deleteExpiredIdempotencyKeys: async (cutoff: Date, limit: number) => {
          assert.equal(cutoff.toISOString(), '2026-09-08T12:00:00.000Z');
          assert.equal(limit, 500);
          events.push('idempotency');
          return 1;
        },
      } as ReservationsService,
      {
        cleanupExpired: async () => {
          events.push('oauthGrants');
          return 0;
        },
        cleanupOrphanedClients: async (cutoff: Date, limit: number) => {
          assert.equal(cutoff.toISOString(), '2026-09-08T12:00:00.000Z');
          assert.equal(limit, 500);
          events.push('oauthClients');
          return 2;
        },
      } as OAuthService,
    );
    await service.runOnce(now);
    assert.deepEqual(events, ['sessions', 'oauthGrants', 'idempotency', 'oauthClients']);
  });
});
