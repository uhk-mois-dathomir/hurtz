import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';

import { McpService } from '../services/mcp.service';
import { BranchesService } from '../../modules/branches/services/branches.service';
import { VehiclesService } from '../../modules/vehicles/services/vehicles.service';
import { ForbiddenException } from '@nestjs/common';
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
  options: {
    branches?: Record<string, unknown>;
    vehicles?: Record<string, unknown>;
    auth?: Record<string, unknown>;
  } = {},
) {
  const transactionManager = {};
  const moduleRef = await Test.createTestingModule({
    providers: [
      McpService,
      { provide: ReservationsService, useValue: reservations },
      { provide: BranchesService, useValue: options.branches ?? {} },
      { provide: VehiclesService, useValue: options.vehicles ?? {} },
      { provide: RequestAuthContextService, useValue: options.auth ?? { getRequired: () => user, requireScope: () => undefined } },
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
  it('lists only active branches through the domain service', async () => {
    const branches = [{ name: 'Hradec Kralove', address: 'City centre', isActive: true }];
    let calls = 0;
    const { service } = await setup({}, undefined, {
      branches: { listActive: async () => { calls += 1; return branches; } },
    });
    const result = await service.executeTool('list_branches', {});
    assert.deepEqual(result.structuredContent?.branches, branches);
    assert.equal(calls, 1);
    await assert.rejects(() => service.executeTool('list_branches', { includeInactive: true }));
  });

  it('returns the public vehicle DTO, not internal fleet fields', async () => {
    const publicVehicle = {
      id: vehicleId, make: 'Skoda', model: 'Octavia',
      dailyRate: 1290, currency: 'CZK', branchName: 'Hradec Kralove',
    };
    const { service } = await setup({}, undefined, {
      vehicles: {
        getById: async (id: string) => {
          assert.equal(id, vehicleId);
          return publicVehicle;
        },
      },
    });
    const result = await service.executeTool('get_vehicle_details', { vehicleId });
    assert.deepEqual(result.structuredContent?.vehicle, publicVehicle);
    assert.equal('latitude' in (result.structuredContent?.vehicle ?? {}), false);
    assert.equal('odometerKm' in (result.structuredContent?.vehicle ?? {}), false);
  });

  it('paginates reservations for the authenticated account only', async () => {
    let customerId: string | undefined;
    let pagination: { page: number; limit: number } | undefined;
    const pageResult = { items: [{ id: '33333333-3333-4333-8333-333333333333' }], total: 1, page: 2, limit: 5 };
    const { service } = await setup({
      findByCustomerPage: async (owner: string, query: { page: number; limit: number }) => {
        customerId = owner;
        pagination = query;
        return pageResult;
      },
    });
    const result = await service.executeTool('list_my_reservations', { page: 2, limit: 5 });
    assert.equal(customerId, user.id);
    assert.deepEqual(pagination, { page: 2, limit: 5 });
    assert.deepEqual(result.structuredContent?.reservations, pageResult);
    await assert.rejects(() => service.executeTool('list_my_reservations', { limit: 500 }));
    await assert.rejects(() => service.executeTool('list_my_reservations', { page: 0 }));
  });

  it('looks up an individual reservation using only the authenticated owner', async () => {
    const reservationId = '33333333-3333-4333-8333-333333333333';
    const resultValue = { id: reservationId, status: 'CONFIRMED' };
    const { service } = await setup({
      getByCustomerId: async (id: string, owner: string) => {
        assert.equal(id, reservationId);
        assert.equal(owner, user.id);
        return resultValue;
      },
    });
    const result = await service.executeTool('get_reservation_details', { reservationId });
    assert.deepEqual(result.structuredContent?.reservation, resultValue);
  });

  it('enforces read/write scopes before calling domain methods', async () => {
    const required: string[] = [];
    let wrote = false;
    const { service } = await setup({
      findByCustomerPage: async () => ({ items: [], total: 0, page: 1, limit: 20 }),
      cancel: async () => { wrote = true; },
    }, undefined, {
      auth: {
        getRequired: () => user,
        requireScope: (scope: string) => {
          required.push(scope);
          if (scope === 'mcp:write') throw new ForbiddenException();
        },
      },
    });
    await service.executeTool('list_my_reservations', {});
    await assert.rejects(() => service.executeTool('cancel_reservation', {
      reservationId: '33333333-3333-4333-8333-333333333333',
    }), ForbiddenException);
    assert.deepEqual(required, ['mcp:read', 'mcp:write']);
    assert.equal(wrote, false);
  });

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
