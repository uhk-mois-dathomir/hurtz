import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';

import { McpService } from '../services/mcp.service';
import { AuditService } from '../../modules/audit/services/audit.service';
import { RequestAuthContextService } from '../../modules/auth/services/request-auth-context.service';
import { UserRole } from '../../modules/auth/entities/user.entity';
import { ReservationsService } from '../../modules/reservations/services/reservations.service';

const user = {
  id: '11111111-1111-4111-8111-111111111111',
  fullName: 'Test User',
  email: 'test@example.com',
  role: UserRole.CUSTOMER,
};
const vehicleId = '22222222-2222-4222-8222-222222222222';
const fingerprint = 'a'.repeat(64);
const period = {
  vehicleId,
  startAt: '2026-11-01T09:00:00.000Z',
  endAt: '2026-11-02T09:00:00.000Z',
};
const services: McpService[] = [];
afterEach(async () => {
  await Promise.all(services.splice(0).map((service) => service.onModuleDestroy()));
});

async function setup(
  reservations: Record<string, unknown>,
  audit: Record<string, unknown> = { record: async () => undefined },
) {
  const transactionManager = {};
  const moduleRef = await Test.createTestingModule({
    providers: [
      McpService,
      { provide: ReservationsService, useValue: reservations },
      { provide: RequestAuthContextService, useValue: { getRequired: () => user, requireScope: () => undefined } },
      { provide: AuditService, useValue: audit },
      { provide: DataSource, useValue: {
        transaction: async (cb: (manager: object) => Promise<unknown>) => cb(transactionManager),
      } },
    ],
  }).compile();
  const service = moduleRef.get(McpService);
  services.push(service);
  return { service, transactionManager };
}

describe('standalone MCP rental tools', () => {
  it('returns a read-only quote without creating a reservation', async () => {
    let creates = 0;
    const { service } = await setup({
      quote: async () => ({ vehicleId, totalPriceCents: 258000, currency: 'CZK', fingerprint }),
      create: async () => { creates += 1; },
    });
    const quoted = await service.executeTool('quote_reservation', period);
    assert.equal(quoted.structuredContent?.quote !== undefined, true);
    assert.equal(creates, 0);
  });

  it('requires a server quote before executing the booking operation', async () => {
    let creates = 0;
    const { service } = await setup({ create: async () => { creates += 1; } });
    await assert.rejects(
      () => service.executeTool('create_reservation', period),
      /invalid_type|Invalid input|expected/i,
    );
    assert.equal(creates, 0);
  });

  it('binds the booking to the authenticated user and audits the transaction', async () => {
    let createdFor: string | undefined;
    const audits: string[] = [];
    const { service, transactionManager } = await setup({
      create: async (input: { customerUserId: string; quoteFingerprint: string }, manager: object) => {
        assert.equal(manager, transactionManager);
        createdFor = input.customerUserId;
        assert.equal(input.quoteFingerprint, fingerprint);
        return { id: '33333333-3333-4333-8333-333333333333' };
      },
    }, { record: async (event: { action: string }, manager: object) => {
      assert.equal(manager, transactionManager);
      audits.push(event.action);
    } });
    const result = await service.executeTool('create_reservation', {
      ...period,
      quotedTotalPriceCents: 258000,
      quotedCurrency: 'CZK',
      quoteFingerprint: fingerprint,
      idempotencyKey: 'mcp-test-001',
    });
    assert.equal(result.isError, undefined);
    assert.equal(createdFor, user.id);
    assert.deepEqual(audits, ['create_reservation']);
  });

  it('cancels only through the authenticated customer service and records audit', async () => {
    const audits: string[] = [];
    const { service } = await setup({
      cancel: async (_id: string, owner: string) => {
        assert.equal(owner, user.id);
        return { id: '33333333-3333-4333-8333-333333333333' };
      },
    }, { record: async (event: { action: string }) => { audits.push(event.action); } });
    const result = await service.executeTool('cancel_reservation', {
      reservationId: '33333333-3333-4333-8333-333333333333',
    });
    assert.equal(result.isError, undefined);
    assert.deepEqual(audits, ['cancel_reservation']);
  });

  it('rolls back a write if auditing fails', async () => {
    const error = new Error('audit failed');
    const { service } = await setup({
      cancel: async () => ({ id: '33333333-3333-4333-8333-333333333333' }),
    }, { record: async () => { throw error; } });
    await assert.rejects(
      () => service.executeTool('cancel_reservation', {
        reservationId: '33333333-3333-4333-8333-333333333333',
      }),
      error,
    );
  });
});
