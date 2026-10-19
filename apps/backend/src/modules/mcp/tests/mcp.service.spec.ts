import { PostgresRateLimiter } from '../../../common/security/postgres-rate-limiter';
import { FixedWindowRateLimiter } from '../../../common/security/rate-limit';
import { WriteRateLimitException } from '../../../common/security/user-write-rate-limiter';
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';

import { McpService } from '../services/mcp.service';
import { BranchesService } from '../../branches/services/branches.service';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { AuditService } from '../../audit/services/audit.service';
import { RequestAuthContextService } from '../../auth/services/request-auth-context.service';
import { UserRole } from '../../auth/entities/user.entity';
import { ReservationsService } from '../../reservations/services/reservations.service';

import { CustomersService } from '../../customers/services/customers.service';
import { PaymentsService } from '../../payments/services/payments.service';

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
    customers?: Record<string, unknown>;
    payments?: Record<string, unknown>;
  } = {},
) {
  const transactionManager = {};
  const moduleRef = await Test.createTestingModule({
    providers: [
      McpService,
      { provide: PostgresRateLimiter, useValue: new FixedWindowRateLimiter() },
      { provide: CustomersService, useValue: options.customers ?? {} },
      { provide: PaymentsService, useValue: options.payments ?? {} },
      { provide: ReservationsService, useValue: reservations },
      { provide: BranchesService, useValue: options.branches ?? {} },
      { provide: VehiclesService, useValue: options.vehicles ?? {} },
      {
        provide: RequestAuthContextService,
        useValue: options.auth ?? { getRequired: () => user, requireScope: () => undefined },
      },
      { provide: AuditService, useValue: audit },
      {
        provide: DataSource,
        useValue: {
          transaction: async (cb: (manager: object) => Promise<unknown>) => cb(transactionManager),
        },
      },
    ],
  }).compile();
  const service = moduleRef.get(McpService);
  services.push(service);
  return { service, transactionManager };
}

describe('standalone MCP rental tools', () => {
  it('returns a retry delay when the shared REST/MCP reservation budget is exhausted', async () => {
    const { service } = await setup({
      cancel: async () => {
        throw new WriteRateLimitException(42);
      },
    });
    const result = await service.executeTool('cancel_reservation', { reservationId: vehicleId });
    assert.equal(result.isError, true);
    assert.deepEqual(result.structuredContent, { code: 'RATE_LIMITED', retryAfterSeconds: 42 });
  });

  it('allows AI bursts and enforces a shared tool budget per account that expires', async (t) => {
    let now = 1000;
    t.mock.method(Date, 'now', () => now);
    let currentUser = user;
    let calls = 0;
    const { service } = await setup({}, undefined, {
      auth: { getRequired: () => currentUser, requireScope: () => undefined },
      branches: {
        listActive: async () => {
          calls += 1;
          return [];
        },
      },
    });
    const burst = await Promise.all(
      Array.from({ length: 20 }, () => service.executeTool('list_branches', {})),
    );
    assert.ok(burst.every((result) => !result.isError));
    for (let call = 20; call < 240; call++) await service.executeTool('list_branches', {});
    const blocked = await service.executeTool('list_branches', {});
    assert.equal(blocked.isError, true);
    assert.deepEqual(blocked.structuredContent, { code: 'RATE_LIMITED', retryAfterSeconds: 60 });
    assert.equal(calls, 240);
    currentUser = { ...user, id: vehicleId };
    assert.equal((await service.executeTool('list_branches', {})).isError, undefined);
    currentUser = user;
    now += 60_000;
    assert.equal((await service.executeTool('list_branches', {})).isError, undefined);
  });

  it('limits writes across tool names while leaving the read budget available', async () => {
    let writes = 0;
    const { service } = await setup(
      {
        cancel: async () => {
          writes += 1;
          return { id: vehicleId };
        },
      },
      undefined,
      {
        branches: { listActive: async () => [] },
      },
    );
    for (let call = 0; call < 30; call++) {
      assert.equal(
        (await service.executeTool('cancel_reservation', { reservationId: vehicleId })).isError,
        undefined,
      );
    }
    const blocked = await service.executeTool('create_reservation', {});
    assert.equal(blocked.structuredContent?.code, 'RATE_LIMITED');
    assert.equal(writes, 30);
    assert.equal((await service.executeTool('list_branches', {})).isError, undefined);
  });

  it('lists only active branches through the domain service', async () => {
    const branches = [{ name: 'Hradec Kralove', address: 'City centre', isActive: true }];
    let calls = 0;
    const { service } = await setup({}, undefined, {
      branches: {
        listActive: async () => {
          calls += 1;
          return branches;
        },
      },
    });
    const result = await service.executeTool('list_branches', {});
    assert.deepEqual(result.structuredContent?.branches, branches);
    assert.equal(calls, 1);
    await assert.rejects(() => service.executeTool('list_branches', { includeInactive: true }));
  });

  it('returns the public vehicle DTO, not internal fleet fields', async () => {
    const publicVehicle = {
      id: vehicleId,
      make: 'Skoda',
      model: 'Octavia',
      dailyRate: 1290,
      currency: 'CZK',
      branchName: 'Hradec Kralove',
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
    const pageResult = {
      items: [{ id: '33333333-3333-4333-8333-333333333333' }],
      total: 1,
      page: 2,
      limit: 5,
    };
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
    const { service } = await setup(
      {
        findByCustomerPage: async () => ({ items: [], total: 0, page: 1, limit: 20 }),
        cancel: async () => {
          wrote = true;
        },
      },
      undefined,
      {
        auth: {
          getRequired: () => user,
          requireScope: (scope: string) => {
            required.push(scope);
            if (scope === 'mcp:write') throw new ForbiddenException();
          },
        },
      },
    );
    await service.executeTool('list_my_reservations', {});
    await assert.rejects(
      () =>
        service.executeTool('cancel_reservation', {
          reservationId: '33333333-3333-4333-8333-333333333333',
        }),
      ForbiddenException,
    );
    assert.deepEqual(required, ['mcp:read', 'mcp:write']);
    assert.equal(wrote, false);
  });

  it('returns a read-only quote without creating a reservation', async () => {
    let creates = 0;
    const { service } = await setup({
      quote: async () => ({ vehicleId, totalPriceCents: 258000, currency: 'CZK', fingerprint }),
      create: async () => {
        creates += 1;
      },
    });
    const quoted = await service.executeTool('quote_reservation', period);
    assert.equal(quoted.structuredContent?.quote !== undefined, true);
    assert.equal(creates, 0);
  });

  it('accepts timezone offsets for quotes, searches and confirmed bookings', async () => {
    const offsetPeriod = {
      vehicleId,
      startAt: '2026-11-01T10:00:00+01:00',
      endAt: '2026-11-02T10:00:00+01:00',
    };
    const expectedStart = new Date('2026-11-01T09:00:00.000Z').toISOString();
    const expectedEnd = new Date('2026-11-02T09:00:00.000Z').toISOString();
    let calls = 0;
    const checkDates = (input: { startAt: Date; endAt: Date }) => {
      assert.equal(input.startAt.toISOString(), expectedStart);
      assert.equal(input.endAt.toISOString(), expectedEnd);
      calls += 1;
    };
    const { service } = await setup({
      quote: async (input: { startAt: Date; endAt: Date }) => {
        checkDates(input);
        return { vehicleId, totalPriceCents: 100000, currency: 'CZK', fingerprint };
      },
      findAvailableVehicles: async (input: { startAt: Date; endAt: Date }) => {
        checkDates(input);
        return [];
      },
      create: async (input: { startAt: Date; endAt: Date }) => {
        checkDates(input);
        return { id: '33333333-3333-4333-8333-333333333333' };
      },
    });
    await service.executeTool('quote_reservation', offsetPeriod);
    await service.executeTool('search_vehicles', {
      startAt: offsetPeriod.startAt,
      endAt: offsetPeriod.endAt,
    });
    await service.executeTool('create_reservation', {
      ...offsetPeriod,
      quoteFingerprint: fingerprint,
      quotedTotalPriceCents: 100000,
      quotedCurrency: 'CZK',
    });
    assert.equal(calls, 3);
    await assert.rejects(() =>
      service.executeTool('quote_reservation', {
        ...offsetPeriod,
        startAt: '2026-11-01T10:00:00',
      }),
    );
  });

  it('requires a server quote before executing the booking operation', async () => {
    let creates = 0;
    const { service } = await setup({
      create: async () => {
        creates += 1;
      },
    });
    await assert.rejects(
      () => service.executeTool('create_reservation', period),
      /invalid_type|Invalid input|expected/i,
    );
    assert.equal(creates, 0);
  });

  it('binds the booking to the authenticated user and audits the transaction', async () => {
    let createdFor: string | undefined;
    const audits: string[] = [];
    const { service, transactionManager } = await setup(
      {
        create: async (
          input: { customerUserId: string; quoteFingerprint: string },
          manager: object,
        ) => {
          assert.equal(manager, transactionManager);
          createdFor = input.customerUserId;
          assert.equal(input.quoteFingerprint, fingerprint);
          return { id: '33333333-3333-4333-8333-333333333333' };
        },
      },
      {
        record: async (event: { action: string }, manager: object) => {
          assert.equal(manager, transactionManager);
          audits.push(event.action);
        },
      },
    );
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
    const { service } = await setup(
      {
        cancel: async (_id: string, owner: string) => {
          assert.equal(owner, user.id);
          return { id: '33333333-3333-4333-8333-333333333333' };
        },
      },
      {
        record: async (event: { action: string }) => {
          audits.push(event.action);
        },
      },
    );
    const result = await service.executeTool('cancel_reservation', {
      reservationId: '33333333-3333-4333-8333-333333333333',
    });
    assert.equal(result.isError, undefined);
    assert.deepEqual(audits, ['cancel_reservation']);
  });

  it('rolls back a write if auditing fails', async () => {
    const error = new Error('audit failed');
    const { service } = await setup(
      {
        cancel: async () => ({ id: '33333333-3333-4333-8333-333333333333' }),
      },
      {
        record: async () => {
          throw error;
        },
      },
    );
    await assert.rejects(
      () =>
        service.executeTool('cancel_reservation', {
          reservationId: '33333333-3333-4333-8333-333333333333',
        }),
      error,
    );
  });
});

describe('customer MCP account and billing tools', () => {
  const reservationId = '33333333-3333-4333-8333-333333333333';
  const profile = {
    userId: user.id,
    phone: '+420777123456',
    driverLicenseNumber: 'AB123456',
    dateOfBirth: '2000-01-01',
    driverLicenseValidUntil: '2030-01-01',
    driverLicenseCategories: ['B'],
  };

  it('binds profile writes to the current customer and marks the domain audit as MCP', async () => {
    let writes = 0;
    const { service } = await setup({}, undefined, {
      customers: {
        getProfile: async (owner: string) => {
          assert.equal(owner, user.id);
          return profile;
        },
        updateProfile: async (owner: string, input: unknown, source: string) => {
          assert.equal(owner, user.id);
          assert.deepEqual(input, { phone: '+420777123456' });
          assert.equal(source, 'MCP');
          writes++;
        },
      },
    });
    const read = await service.executeTool('get_my_profile', {});
    assert.equal(read.structuredContent?.profile !== undefined, true);
    assert.equal(JSON.stringify(read).includes('staff'), false);
    await service.executeTool('update_my_profile', { phone: '+420777123456' });
    for (const input of [
      {},
      { userId: user.id },
      { driverLicenseVerifiedAt: '2026-01-01' },
      { role: 'ADMIN' },
      { phone: 'invalid' },
      { dateOfBirth: '2026-02-30' },
      { driverLicenseCategories: ['B', 'B'] },
    ]) {
      await assert.rejects(() => service.executeTool('update_my_profile', input));
    }
    assert.equal(writes, 1);
  });

  it('passes authenticated identity to all billing services', async () => {
    const ids: string[] = [];
    const read = async (id: string, identity: unknown) => {
      assert.equal(identity, user);
      ids.push(id);
      return [];
    };
    const { service } = await setup({}, undefined, {
      payments: { statement: read, list: read },
    });
    await service.executeTool('get_reservation_statement', { reservationId });
    await service.executeTool('list_reservation_payments', { reservationId });
    assert.deepEqual(ids, [reservationId, reservationId]);
    await assert.rejects(() =>
      service.executeTool('get_reservation_statement', { reservationId, userId: user.id }),
    );
  });

  it('checks write scope before profile or reservation changes reach their domain services', async () => {
    let writes = 0;
    const { service } = await setup(
      {
        changeForCustomer: async () => {
          writes++;
        },
      },
      undefined,
      {
        customers: {
          updateProfile: async () => {
            writes++;
          },
        },
        auth: {
          getRequired: () => user,
          requireScope: (scope: string) => {
            if (scope === 'mcp:write') throw new ForbiddenException();
          },
        },
      },
    );
    for (const name of ['update_my_profile', 'change_reservation']) {
      await assert.rejects(() => service.executeTool(name, {}), ForbiddenException);
    }
    assert.equal(writes, 0);
  });

  it('does not expose customer tools as an administrator API', async () => {
    const { service } = await setup({}, undefined, {
      auth: {
        requireScope: () => undefined,
        getRequired: () => ({ ...user, role: UserRole.ADMIN }),
      },
    });
    await assert.rejects(() => service.executeTool('get_my_profile', {}), ForbiddenException);
  });

  it('requires a change quote, uses the authenticated owner and marks the change as MCP', async () => {
    let writes = 0;
    const { service } = await setup({
      quoteChangeForCustomer: async (
        owner: string,
        input: { reservationId: string; startAt: Date },
      ) => {
        assert.equal(owner, user.id);
        assert.equal(input.reservationId, reservationId);
        assert.equal(input.startAt.toISOString(), period.startAt);
        return { fingerprint };
      },
      changeForCustomer: async (
        owner: string,
        input: { reservationId: string },
        source: string,
      ) => {
        assert.equal(owner, user.id);
        assert.equal(input.reservationId, reservationId);
        assert.equal(source, 'MCP');
        writes++;
        return { id: reservationId };
      },
    });
    const change = { reservationId, startAt: period.startAt, endAt: period.endAt };
    await service.executeTool('quote_reservation_change', change);
    await assert.rejects(() => service.executeTool('change_reservation', change));
    await service.executeTool('change_reservation', {
      ...change,
      quoteFingerprint: fingerprint,
      quotedTotalPriceCents: 258000,
      quotedCurrency: 'CZK',
    });
    assert.equal(writes, 1);
  });
});
