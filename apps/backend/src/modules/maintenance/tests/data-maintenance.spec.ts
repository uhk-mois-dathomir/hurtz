import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';

import { AuthService } from '../../auth/services/auth.service';
import { ReservationsService } from '../../reservations/services/reservations.service';
import { OAuthService } from '../../oauth/services/oauth.service';
import { DataMaintenanceService } from '../services/data-maintenance.service';

describe('data retention cleanup', () => {
  it('cleans expired sessions, OAuth grants and reservation retry keys', async () => {
    const events: string[] = [];
    const now = new Date('2026-10-08T12:00:00Z');
    const module = await Test.createTestingModule({
      providers: [
        DataMaintenanceService,
        {
          provide: AuthService,
          useValue: {
            cleanupExpiredSessions: async () => {
              events.push('sessions');
              return 1;
            },
          },
        },
        { provide: ConfigService, useValue: new ConfigService({ DATA_RETENTION_DAYS: 30 }) },
        {
          provide: ReservationsService,
          useValue: {
            deleteExpiredIdempotencyKeys: async (cutoff: Date, limit: number) => {
              assert.equal(cutoff.toISOString(), '2026-09-08T12:00:00.000Z');
              assert.equal(limit, 500);
              events.push('idempotency');
              return 1;
            },
          },
        },
        {
          provide: OAuthService,
          useValue: {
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
          },
        },
      ],
    }).compile();
    await module.get(DataMaintenanceService).runOnce(now);
    assert.deepEqual(events, ['sessions', 'oauthGrants', 'idempotency', 'oauthClients']);
    await module.close();
  });
  it('drains multiple full batches but bounds work per run', async () => {
    for (const backlog of [1201, 20000]) {
      let remaining = backlog;
      let calls = 0;
      const module = await Test.createTestingModule({
        providers: [
          DataMaintenanceService,
          { provide: ConfigService, useValue: new ConfigService({ DATA_RETENTION_DAYS: 30 }) },
          { provide: AuthService, useValue: { cleanupExpiredSessions: async () => 0 } },
          {
            provide: OAuthService,
            useValue: { cleanupExpired: async () => 0, cleanupOrphanedClients: async () => 0 },
          },
          {
            provide: ReservationsService,
            useValue: {
              deleteExpiredIdempotencyKeys: async (_cutoff: Date, limit: number) => {
                calls += 1;
                const removed = Math.min(remaining, limit);
                remaining -= removed;
                return removed;
              },
            },
          },
        ],
      }).compile();
      await module.get(DataMaintenanceService).runOnce();
      assert.equal(remaining, backlog === 1201 ? 0 : 10000);
      assert.equal(calls, backlog === 1201 ? 3 : 20);
      await module.close();
    }
  });

  it('waits for active cleanup before database shutdown', async () => {
    let release = () => {};
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const events: string[] = [];
    const module = await Test.createTestingModule({
      providers: [
        DataMaintenanceService,
        { provide: ConfigService, useValue: new ConfigService({ DATA_RETENTION_DAYS: 30 }) },
        {
          provide: AuthService,
          useValue: {
            cleanupExpiredSessions: async () => {
              events.push('started');
              await pending;
              events.push('sessions');
            },
          },
        },
        {
          provide: OAuthService,
          useValue: {
            cleanupExpired: async () => {
              events.push('oauth');
              return 0;
            },
            cleanupOrphanedClients: async () => {
              events.push('clients');
              return 0;
            },
          },
        },
        {
          provide: ReservationsService,
          useValue: {
            deleteExpiredIdempotencyKeys: async () => {
              events.push('reservations');
              return 0;
            },
          },
        },
      ],
    }).compile();
    const service = module.get(DataMaintenanceService);
    service.onModuleInit();
    const stopping = service.onModuleDestroy().then(() => {
      events.push('stopped');
    });
    try {
      await Promise.resolve();
      assert.deepEqual(events, ['started']);
    } finally {
      release();
      await stopping;
      await module.close();
    }
    assert.deepEqual(events, [
      'started',
      'sessions',
      'oauth',
      'reservations',
      'clients',
      'stopped',
    ]);
  });
});
