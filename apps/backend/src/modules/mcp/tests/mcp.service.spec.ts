import { AuditSource } from '../../audit/entities/audit-log.entity';
import { NestRateLimiter } from '../../../common/security/nestjs-rate-limiter';
import { FixedWindowRateLimiter } from '../../../common/security/rate-limit-test-helper';
import { WriteRateLimitException } from '../../../common/security/user-write-rate-limiter';
import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { AdminMcpTools } from '../services/admin-mcp-tools';
import { CustomerMcpTools } from '../services/customer-mcp-tools';
import { McpService } from '../services/mcp.service';
import { AdminService } from '../../admin/services/admin.service';
import { FleetService } from '../../fleet/services/fleet.service';
import { VehicleImagesService } from '../../vehicles/services/vehicle-images.service';
import { BranchesService } from '../../branches/services/branches.service';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { RequestAuthContextService } from '../../auth/services/request-auth-context.service';
import { UserRole } from '../../auth/entities/user.entity';
import { AfterHoursReturnsService } from '../../reservations/services/after-hours-returns.service';
import { HandoverReportsService } from '../../reservations/services/handover-reports.service';
import { RentalLifecycleService } from '../../reservations/services/rental-lifecycle.service';
import { ReservationChangeService } from '../../reservations/services/reservation-change.service';
import { ReservationQuoteService } from '../../reservations/services/reservation-quote.service';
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
  options: {
    branches?: Record<string, unknown>;
    vehicles?: Record<string, unknown>;
    auth?: Record<string, unknown>;
    customers?: Record<string, unknown>;
    payments?: Record<string, unknown>;
    admin?: Record<string, unknown>;
    fleet?: Record<string, unknown>;
    images?: Record<string, unknown>;
    lifecycle?: Record<string, unknown>;
    afterHours?: Record<string, unknown>;
    handoverReports?: Record<string, unknown>;
  } = {},
) {
  const moduleRef = await Test.createTestingModule({
    providers: [
      McpService,
      AdminMcpTools,
      CustomerMcpTools,
      { provide: AdminService, useValue: options.admin ?? {} },
      { provide: FleetService, useValue: options.fleet ?? {} },
      { provide: VehicleImagesService, useValue: options.images ?? {} },
      { provide: NestRateLimiter, useValue: new FixedWindowRateLimiter() },
      { provide: CustomersService, useValue: options.customers ?? {} },
      { provide: PaymentsService, useValue: options.payments ?? {} },
      { provide: ReservationsService, useValue: reservations },
      { provide: ReservationQuoteService, useValue: reservations },
      { provide: ReservationChangeService, useValue: reservations },
      { provide: RentalLifecycleService, useValue: options.lifecycle ?? {} },
      { provide: AfterHoursReturnsService, useValue: options.afterHours ?? {} },
      { provide: HandoverReportsService, useValue: options.handoverReports ?? {} },
      { provide: BranchesService, useValue: options.branches ?? {} },
      { provide: VehiclesService, useValue: options.vehicles ?? {} },
      {
        provide: RequestAuthContextService,
        useValue: options.auth ?? { getRequired: () => user, requireScope: () => undefined },
      },
    ],
  }).compile();
  const service = moduleRef.get(McpService);
  services.push(service);
  return { service };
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
    const { service } = await setup(
      {},
      {
        auth: { getRequired: () => currentUser, requireScope: () => undefined },
        branches: {
          listActive: async () => {
            calls += 1;
            return [];
          },
        },
      },
    );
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
    const { service } = await setup(
      {},
      {
        branches: {
          listActive: async () => {
            calls += 1;
            return branches;
          },
        },
      },
    );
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
    const { service } = await setup(
      {},
      {
        vehicles: {
          getById: async (id: string) => {
            assert.equal(id, vehicleId);
            return publicVehicle;
          },
        },
      },
    );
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

  it('binds booking identity and delegates the MCP audit source to the domain service', async () => {
    let createdFor: string | undefined;
    const { service } = await setup({
      create: async (
        input: { customerUserId: string; quoteFingerprint: string },
        source: AuditSource,
      ) => {
        createdFor = input.customerUserId;
        assert.equal(input.quoteFingerprint, fingerprint);
        assert.equal(source, AuditSource.MCP);
        return { id: '33333333-3333-4333-8333-333333333333' };
      },
    });
    const result = await service.executeTool('create_reservation', {
      ...period,
      quotedTotalPriceCents: 258000,
      quotedCurrency: 'CZK',
      quoteFingerprint: fingerprint,
      idempotencyKey: 'mcp-test-001',
    });
    assert.equal(result.isError, undefined);
    assert.equal(createdFor, user.id);
  });

  it('cancels through the authenticated customer service with the MCP audit source', async () => {
    let cancelled = false;
    const { service } = await setup({
      cancel: async (
        id: string,
        owner: string,
        reason: string | undefined,
        source: AuditSource,
      ) => {
        assert.equal(owner, user.id);
        assert.equal(reason, undefined);
        assert.equal(source, AuditSource.MCP);
        cancelled = true;
        return { id };
      },
    });
    const result = await service.executeTool('cancel_reservation', {
      reservationId: '33333333-3333-4333-8333-333333333333',
    });
    assert.equal(result.isError, undefined);
    assert.equal(cancelled, true);
  });

  it('propagates domain transaction failures', async () => {
    const error = new Error('audit failed');
    const { service } = await setup({
      cancel: async () => {
        throw error;
      },
    });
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
    const { service } = await setup(
      {},
      {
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
      },
    );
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
    const { service } = await setup(
      {},
      {
        payments: { statement: read, list: read },
      },
    );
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

  it('allows an administrator to use customer self-service tools scoped to their own account and enforces ownership', async () => {
    const adminUser = {
      ...user,
      id: '44444444-4444-4444-8444-444444444444',
      role: UserRole.ADMIN,
    };
    const ownedReservationId = '55555555-5555-4555-8555-555555555555';
    const foreignReservationId = '66666666-6666-4666-8666-666666666666';
    const profileCalls: unknown[][] = [];
    let statementCalls = 0;

    const { service } = await setup(
      {
        getByCustomerId: async (id: string, ownerId: string) => {
          if (id !== ownedReservationId || ownerId !== adminUser.id) {
            throw new Error('Reservation not found');
          }
          return { id };
        },
      },
      {
        auth: {
          requireScope: () => undefined,
          getRequired: () => adminUser,
        },
        customers: {
          getProfile: async (id: string) => {
            assert.equal(id, adminUser.id);
            return {
              phone: '+420 777 000 111',
              dateOfBirth: '1990-01-01',
              driverLicenseNumber: 'AD123456',
              driverLicenseValidUntil: '2031-01-01',
              driverLicenseCategories: ['B'],
            };
          },
          updateProfile: async (...args: unknown[]) => {
            profileCalls.push(args);
          },
        },
        payments: {
          statement: async (id: string) => {
            statementCalls += 1;
            return { reservationId: id, remainingAmount: 0 };
          },
          list: async () => ({ items: [], total: 0, page: 1, limit: 20, hasMore: false }),
        },
      },
    );

    const profileResult = await service.executeTool('get_my_profile', {});
    assert.equal(profileResult.isError, undefined);
    await service.executeTool('update_my_profile', { phone: '+420 777 000 222' });
    assert.deepEqual(profileCalls, [
      [adminUser.id, { phone: '+420 777 000 222' }, AuditSource.MCP],
    ]);

    await service.executeTool('get_reservation_statement', { reservationId: ownedReservationId });
    assert.equal(statementCalls, 1);
    await assert.rejects(() =>
      service.executeTool('get_reservation_statement', { reservationId: foreignReservationId }),
    );
    await assert.rejects(() =>
      service.executeTool('list_reservation_payments', { reservationId: foreignReservationId }),
    );
    assert.equal(statementCalls, 1);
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

  it('lists and submits customer hand-over reports with validation and AuditSource.MCP', async () => {
    const calls: unknown[][] = [];
    const expectedList = { reports: [], openStages: ['PICKUP'] };
    const expectedReport = {
      id: '77777777-7777-4777-8777-777777777777',
      stage: 'PICKUP',
      odometerKm: 42500,
      fuelPercent: 80,
      checklist: ['EXTERIOR_WITHOUT_DAMAGE', 'INTERIOR_CLEAN'],
      conditionNotes: 'Minor scuff on rear bumper',
    };
    const { service } = await setup(
      {},
      {
        handoverReports: {
          listForCustomer: async (...args: unknown[]) => {
            calls.push(['listForCustomer', ...args]);
            return expectedList;
          },
          submit: async (...args: unknown[]) => {
            calls.push(['submit', ...args]);
            return expectedReport;
          },
        },
      },
    );

    const listed = await service.executeTool('list_handover_reports', { reservationId });
    assert.deepEqual(listed.structuredContent?.handoverReports, expectedList);

    const submitted = await service.executeTool('submit_handover_report', {
      reservationId,
      stage: 'PICKUP',
      odometerKm: 42500,
      fuelPercent: 80,
      checklist: ['EXTERIOR_WITHOUT_DAMAGE', 'INTERIOR_CLEAN'],
      conditionNotes: 'Minor scuff on rear bumper',
    });
    assert.deepEqual(submitted.structuredContent?.handoverReport, expectedReport);

    // Reject duplicate checklist items, invalid fuel percent and unknown stage before service call.
    await assert.rejects(() =>
      service.executeTool('submit_handover_report', {
        reservationId,
        stage: 'PICKUP',
        odometerKm: 42500,
        checklist: ['INTERIOR_CLEAN', 'INTERIOR_CLEAN'],
      }),
    );
    await assert.rejects(() =>
      service.executeTool('submit_handover_report', {
        reservationId,
        stage: 'PICKUP',
        odometerKm: 42500,
        fuelPercent: 101,
        checklist: [],
      }),
    );
    await assert.rejects(() =>
      service.executeTool('submit_handover_report', {
        reservationId,
        stage: 'INVALID',
        odometerKm: 42500,
        checklist: [],
      }),
    );

    assert.deepEqual(calls, [
      ['listForCustomer', reservationId, user.id],
      [
        'submit',
        reservationId,
        user.id,
        {
          stage: 'PICKUP',
          odometerKm: 42500,
          fuelPercent: 80,
          checklist: ['EXTERIOR_WITHOUT_DAMAGE', 'INTERIOR_CLEAN'],
          conditionNotes: 'Minor scuff on rear bumper',
        },
        AuditSource.MCP,
      ],
    ]);
  });
});

describe('administrator MCP tools', () => {
  const admin = { ...user, id: '44444444-4444-4444-8444-444444444444', role: UserRole.ADMIN };
  const adminAuth = { getRequired: () => admin, requireScope: () => undefined };
  const images = [
    { url: 'https://cdn.example.com/octavia-front.jpg', description: 'Front view' },
    { url: 'https://cdn.example.com/octavia-interior.jpg', description: 'Interior' },
  ];

  it('replaces the vehicle gallery through the domain service with the MCP audit source', async () => {
    const calls: unknown[][] = [];
    const { service } = await setup(
      {},
      {
        auth: adminAuth,
        images: {
          replace: async (...args: unknown[]) => {
            calls.push(args);
            return images.map((image, position) => ({ id: vehicleId, position, ...image }));
          },
        },
      },
    );
    const result = await service.executeTool('admin_set_vehicle_images', { vehicleId, images });
    assert.equal(result.isError, undefined);
    assert.deepEqual(calls, [[vehicleId, { images }, admin.id, AuditSource.MCP]]);
  });

  it('rejects unsafe image URLs before reaching the domain service', async () => {
    let calls = 0;
    const { service } = await setup(
      {},
      {
        auth: adminAuth,
        images: {
          replace: async () => {
            calls += 1;
            return [];
          },
        },
      },
    );
    for (const url of [
      'ftp://cdn.example.com/car.jpg',
      'https://user:secret@cdn.example.com/car.jpg',
      'not a url',
    ]) {
      await assert.rejects(() =>
        service.executeTool('admin_set_vehicle_images', {
          vehicleId,
          images: [{ url, description: 'Front' }],
        }),
      );
    }
    await assert.rejects(() =>
      service.executeTool('admin_set_vehicle_images', {
        vehicleId,
        images: Array.from({ length: 21 }, () => images[0]),
      }),
    );
    assert.equal(calls, 0);
  });

  it('updates fleet data with the MCP source and never accepts RENTED or empty changes', async () => {
    const calls: unknown[][] = [];
    const { service } = await setup(
      {},
      {
        auth: adminAuth,
        fleet: {
          update: async (...args: unknown[]) => {
            calls.push(args);
            return { id: vehicleId };
          },
        },
      },
    );
    await service.executeTool('admin_update_fleet_vehicle', {
      vehicleId,
      status: 'MAINTENANCE',
      dailyRate: 1290.5,
    });
    await assert.rejects(() =>
      service.executeTool('admin_update_fleet_vehicle', { vehicleId, status: 'RENTED' }),
    );
    await assert.rejects(() => service.executeTool('admin_update_fleet_vehicle', { vehicleId }));
    assert.deepEqual(calls, [
      [vehicleId, { status: 'MAINTENANCE', dailyRate: 1290.5 }, admin.id, AuditSource.MCP],
    ]);
  });

  it('refuses admin tools to customers and admin writes without the write scope', async () => {
    let calls = 0;
    const fleet = {
      listPage: async () => {
        calls += 1;
        return [];
      },
      update: async () => {
        calls += 1;
        return {};
      },
    };
    const { service: customerService } = await setup({}, { fleet });
    await assert.rejects(
      () => customerService.executeTool('admin_list_fleet', {}),
      ForbiddenException,
    );
    const { service: readOnlyAdmin } = await setup(
      {},
      {
        fleet,
        auth: {
          getRequired: () => admin,
          requireScope: (scope: string) => {
            if (scope === 'mcp:write') throw new ForbiddenException(scope);
          },
        },
      },
    );
    await readOnlyAdmin.executeTool('admin_list_fleet', {});
    await assert.rejects(
      () => readOnlyAdmin.executeTool('admin_update_fleet_vehicle', { vehicleId, seats: 4 }),
      ForbiddenException,
    );
    assert.equal(calls, 1);
  });

  it('delegates new admin customer, reservation, lifecycle and payment tools with AuditSource.MCP', async () => {
    const calls: unknown[][] = [];
    const customerId = '44444444-4444-4444-8444-444444444444';
    const reservationId = '55555555-5555-4555-8555-555555555555';
    const { service } = await setup(
      {
        createForAdmin: async (...args: unknown[]) => {
          calls.push(['createForAdmin', ...args]);
          return { id: reservationId };
        },
        cancelForAdmin: async (...args: unknown[]) => {
          calls.push(['cancelForAdmin', ...args]);
          return { id: reservationId, status: 'CANCELLED' };
        },
      },
      {
        auth: adminAuth,
        admin: {
          createCustomer: async (...args: unknown[]) => {
            calls.push(['createCustomer', ...args]);
            return { userId: customerId, accountStatus: 'PENDING' };
          },
        },
        customers: {
          updateProfile: async (...args: unknown[]) => {
            calls.push(['updateProfile', ...args]);
            return { userId: customerId, phone: '+420 777 111 222' };
          },
        },
        lifecycle: {
          pickupForAdmin: async (...args: unknown[]) => {
            calls.push(['pickupForAdmin', ...args]);
            return { id: reservationId };
          },
        },
        payments: {
          create: async (...args: unknown[]) => {
            calls.push(['recordPayment', ...args]);
            return { id: '66666666-6666-4666-8666-666666666666' };
          },
        },
      },
    );

    await service.executeTool('admin_create_customer', {
      fullName: 'Karel Novak',
      email: 'karel@example.com',
      phone: '+420 777 111 222',
    });
    await service.executeTool('admin_update_customer_profile', {
      userId: customerId,
      driverLicenseNumber: 'AB123456',
    });
    await service.executeTool('admin_create_reservation', {
      customerUserId: customerId,
      vehicleId,
      startAt: period.startAt,
      endAt: period.endAt,
      quoteFingerprint: fingerprint,
      quotedTotalPriceCents: 120000,
      quotedCurrency: 'CZK',
    });
    await service.executeTool('admin_pickup_reservation', {
      reservationId,
      odometerKm: 42000,
      documentsVerified: true,
    });
    await service.executeTool('admin_record_payment', {
      reservationId,
      amount: 1200,
      method: 'CASH',
    });
    await service.executeTool('admin_cancel_reservation', {
      reservationId,
      reason: 'Customer called',
    });

    // Never allow CARD or SIMULATED in admin_record_payment.
    await assert.rejects(() =>
      service.executeTool('admin_record_payment', {
        reservationId,
        amount: 1200,
        method: 'CARD',
      }),
    );
    // Physical document verification is required for pickup.
    await assert.rejects(() =>
      service.executeTool('admin_pickup_reservation', {
        reservationId,
        odometerKm: 42000,
        documentsVerified: false,
      }),
    );

    assert.equal(calls.length, 6);
    assert.equal(calls[0]?.at(-1), AuditSource.MCP);
    assert.equal(calls[1]?.[3], AuditSource.MCP);
    assert.equal(calls[2]?.at(-1), AuditSource.MCP);
    assert.equal(calls[3]?.at(-1), AuditSource.MCP);
    assert.equal(calls[4]?.at(-1), AuditSource.MCP);
    assert.equal(calls[5]?.at(-1), AuditSource.MCP);
  });

  it('reads customer hand-over reports for admins and refuses customers', async () => {
    const reservationId = '55555555-5555-4555-8555-555555555555';
    const expected = { reports: [], openStages: ['RETURN'] };
    let calls = 0;
    const handoverReports = {
      listForAdmin: async (id: string) => {
        calls += 1;
        assert.equal(id, reservationId);
        return expected;
      },
    };
    const { service: adminService } = await setup({}, { auth: adminAuth, handoverReports });
    const result = await adminService.executeTool('admin_list_handover_reports', { reservationId });
    assert.deepEqual(result.structuredContent?.handoverReports, expected);

    const { service: customerService } = await setup({}, { handoverReports });
    await assert.rejects(
      () => customerService.executeTool('admin_list_handover_reports', { reservationId }),
      ForbiddenException,
    );
    assert.equal(calls, 1);
  });
});
