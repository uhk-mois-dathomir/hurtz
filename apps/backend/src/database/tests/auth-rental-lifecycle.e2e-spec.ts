import { PaymentsRepository } from '../../modules/payments/repositories/payments.repository';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { DataSource } from 'typeorm';
import { AuditService } from '../../modules/audit/services/audit.service';
import { AuditLog } from '../../modules/audit/entities/audit-log.entity';
import { BranchesService } from '../../modules/branches/services/branches.service';
import { Branch } from '../../modules/branches/entities/branch.entity';
import { RentalLifecycleService } from '../../modules/reservations/services/rental-lifecycle.service';
import { Vehicle, VehicleStatus } from '../../modules/vehicles/entities/vehicle.entity';
import { VehicleEvent } from '../../modules/vehicles/entities/vehicle-event.entity';
import { Reservation } from '../../modules/reservations/entities/reservation.entity';
import { VehicleBlock } from '../../modules/reservations/entities/vehicle-block.entity';
import assert from 'node:assert/strict';
import { Server } from 'node:http';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';

import { ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { QueryFailedError } from 'typeorm';

import { AppModule } from '../../app.module';
import { getLocalDayBounds } from '../../common/time/time-zone';
import { getRentalDays } from '../../modules/reservations/domain/rental-days';
import { ProblemDetailsFilter } from '../../common/filters/problem-details.filter';
import {
  createOriginProtectionMiddleware,
  parseAllowedOrigins,
} from '../../common/security/origin-policy';
import { User, UserRole } from '../../modules/auth/entities/user.entity';
import dataSource from '../data-source';
import { assertSafeE2eDatabase } from './test-database.guard';

let app: INestApplication | undefined;
let baseUrl = '';

function hasConstraint(error: unknown, constraint: string): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const cause: unknown = error.driverError;
  return (
    typeof cause === 'object' &&
    cause !== null &&
    'constraint' in cause &&
    cause.constraint === constraint
  );
}

async function cleanDatabase(): Promise<void> {
  assertSafeE2eDatabase();
  await dataSource.query(
    'TRUNCATE TABLE ' +
      'audit_logs, auth_sessions, ' +
      'reservation_idempotency, vehicle_blocks, reservations, vehicle_events, vehicles, branches, users ' +
      'RESTART IDENTITY CASCADE',
  );
}

async function request(
  path: string,
  options: {
    readonly method?: string;
    readonly cookie?: string;
    readonly body?: unknown;
    readonly origin?: string | null;
    readonly idempotencyKey?: string;
  } = {},
): Promise<{ readonly response: Response; readonly body: unknown }> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.cookie !== undefined) {
    headers.Cookie = options.cookie;
  }
  if (options.idempotencyKey !== undefined) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }
  if (
    options.origin !== null &&
    (options.origin !== undefined || !['GET', 'HEAD', 'OPTIONS'].includes(options.method ?? 'GET'))
  ) {
    headers.Origin = options.origin ?? 'http://localhost:5173';
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const text = await response.text();
  let body: unknown = null;
  if (text !== '') {
    body = JSON.parse(text);
  }

  return { response, body };
}

function sessionCookie(response: Response): string {
  const header = response.headers.get('set-cookie');
  assert.ok(header);
  const cookie = header.split(';')[0];
  assert.ok(cookie);
  return cookie;
}

function getObject(value: unknown): Record<string, unknown> {
  assert.equal(typeof value, 'object');
  assert.notEqual(value, null);
  assert.equal(Array.isArray(value), false);
  return value as Record<string, unknown>;
}

function getArray(value: unknown): unknown[] {
  const page = getObject(value);
  assert.equal(Array.isArray(page.items), true);
  assert.equal(typeof page.page, 'number');
  assert.equal(typeof page.limit, 'number');
  assert.equal(typeof page.total, 'number');
  return page.items as unknown[];
}

async function register(email: string, fullName: string): Promise<string> {
  const { response } = await request('/auth/register', {
    method: 'POST',
    body: {
      fullName,
      email,
      password: 'correct-horse-battery-staple',
    },
  });
  assert.equal(response.status, 201);
  return sessionCookie(response);
}

async function verifyRentalLicense(customer: string): Promise<void> {
  const updated = await request('/customers/me', {
    method: 'PATCH',
    cookie: customer,
    body: {
      phone: '+420 777 123 456',
      dateOfBirth: '1995-05-10',
      driverLicenseNumber: 'AB123456',
      driverLicenseValidUntil: '2030-12-31',
      driverLicenseCategories: ['B'],
    },
  });
  assert.equal(updated.response.status, 200);
}

async function createRentalFixture(oneWay = false): Promise<{
  admin: string;
  customer: string;
  vehicleId: string;
  reservationId: string;
  pickupBranchId: string;
}> {
  const admin = await register('rental-admin@example.com', 'Rental Admin');
  await dataSource
    .getRepository(User)
    .update({ email: 'rental-admin@example.com' }, { role: UserRole.ADMIN });
  const customer = await register('rental-customer@example.com', 'Rental Customer');
  await verifyRentalLicense(customer);
  const branch = await request('/branches', {
    method: 'POST',
    cookie: admin,
    body: { name: 'Rental start' },
  });
  assert.equal(branch.response.status, 201);
  const pickupBranchId = getObject(branch.body).id;
  assert.ok(typeof pickupBranchId === 'string');
  const destination = await request('/branches', {
    method: 'POST',
    cookie: admin,
    body: { name: 'Rental destination' },
  });
  assert.equal(destination.response.status, 201);
  const created = await request('/fleet', {
    method: 'POST',
    cookie: admin,
    body: {
      make: 'Skoda',
      model: 'Octavia',
      registrationPlate: 'NEW-0001',
      vin: 'TMBJG7NE7L0123456',
      category: 'COMPACT',
      transmission: 'AUTOMATIC',
      fuelType: 'PETROL',
      seats: 5,
      dailyRate: 1000,
      currency: 'CZK',
      status: 'AVAILABLE',
      odometerKm: 100,
      branchName: 'Rental start',
      latitude: 50,
      longitude: 15,
    },
  });
  assert.equal(created.response.status, 201);
  const vehicleId = getObject(created.body).id;
  assert.ok(typeof vehicleId === 'string');
  const start = Date.now() + 60000;
  const startAt = new Date(start).toISOString();
  const endAt = new Date(start + 86400000).toISOString();
  const input = {
    vehicleId,
    startAt,
    endAt,
    ...(oneWay ? { returnBranchId: getObject(destination.body).id } : {}),
  };
  const quote = await request('/reservations/quote', { method: 'POST', body: input });
  assert.equal(quote.response.status, 200);
  const booking = await request('/reservations', {
    method: 'POST',
    cookie: customer,
    body: { ...input, quoteFingerprint: getObject(quote.body).fingerprint },
  });
  assert.equal(booking.response.status, 201);
  const reservationId = getObject(booking.body).id;
  assert.ok(typeof reservationId === 'string');
  return { admin, customer, vehicleId, reservationId, pickupBranchId };
}

describe('authenticated rental lifecycle e2e', () => {
  before(async () => {
    assertSafeE2eDatabase();
    if (!dataSource.isInitialized) {
      await dataSource.initialize();
    }
    await dataSource.runMigrations();
  });

  beforeEach(async () => {
    await cleanDatabase();

    // Each scenario owns its in-memory rate limits as well as its database fixtures.
    app = await NestFactory.create(AppModule, { logger: false });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new ProblemDetailsFilter());
    app.use(createOriginProtectionMiddleware(parseAllowedOrigins('http://localhost:5173')));
    app.setGlobalPrefix('api');
    await app.listen(0, '127.0.0.1');

    const server: unknown = app.getHttpServer();
    assert.ok(server instanceof Server);
    const address = server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('Unable to determine e2e server port');
    }
    baseUrl = `http://127.0.0.1:${address.port}/api`;
  });

  afterEach(async () => {
    if (app !== undefined) await app.close();
    app = undefined;
  });

  after(async () => {
    if (dataSource.isInitialized) {
      await cleanDatabase();
      await dataSource.destroy();
    }
  });

  it('enables key drop by default and safely records customer reports before staff inspection', async () => {
    const fixture = await createRentalFixture();
    const path = `/reservations/${fixture.reservationId}`;
    const post = (cookie = fixture.customer, body: unknown = { notes: '  Keys deposited  ' }) =>
      request(`${path}/after-hours-return`, { method: 'POST', cookie, body });
    const branch = await request(`${path}/return-branch`, { cookie: fixture.customer });
    assert.equal(branch.response.status, 200);
    assert.ok(getObject(branch.body).afterHoursReturnInstructions);
    assert.equal((await post()).response.status, 409);
    assert.equal(
      (await request(`${path}/after-hours-return`, { method: 'POST', body: {} })).response.status,
      401,
    );
    // Admin cannot report after-hours return on another customer's reservation (ownership check).
    assert.equal((await post(fixture.admin)).response.status, 404);
    const other = await register('other-dropoff@example.com', 'Other Driver');
    assert.equal((await post(other)).response.status, 404);
    assert.equal((await request(`${path}/return-branch`, { cookie: other })).response.status, 404);
    assert.equal(
      (
        await request(`/reservations/admin/${fixture.reservationId}/pickup`, {
          method: 'PATCH',
          cookie: fixture.admin,
          body: { documentsVerified: true, odometerKm: 100 },
        })
      ).response.status,
      200,
    );
    await request('/branches/Rental%20start', {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { afterHoursReturnInstructions: null },
    });
    assert.equal((await post()).response.status, 409);
    await request('/branches/Rental%20start', {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { afterHoursReturnInstructions: 'Use the marked return bay and key box.' },
    });
    assert.equal((await post(fixture.customer, { notes: 'x'.repeat(2001) })).response.status, 400);
    const reports = await Promise.all([post(), post()]);
    for (const report of reports) assert.equal(report.response.status, 200);
    const report = getObject(reports[0]?.body);
    assert.equal(
      report.afterHoursReturnReportedAt,
      getObject(reports[1]?.body).afterHoursReturnReportedAt,
    );
    assert.equal(report.afterHoursReturnNotes, 'Keys deposited');
    assert.equal(
      report.afterHoursReturnInstructionsSnapshot,
      'Use the marked return bay and key box.',
    );
    assert.equal(report.status, 'CONFIRMED');
    assert.equal(report.returnAt, null);
    assert.equal(
      (await dataSource.getRepository(Vehicle).findOneByOrFail({ id: fixture.vehicleId })).status,
      VehicleStatus.RENTED,
    );
    assert.equal(
      await dataSource
        .getRepository(AuditLog)
        .countBy({ entityId: fixture.reservationId, action: 'report_after_hours_return' }),
      1,
    );
    assert.equal(
      (
        await request(`${path}/change-quote`, {
          method: 'POST',
          cookie: fixture.customer,
          body: { startAt: report.startAt, endAt: new Date(Date.now() + 172800000).toISOString() },
        })
      ).response.status,
      409,
    );
    await request('/branches/Rental%20start', {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { afterHoursReturnInstructions: null, isActive: false },
    });
    assert.equal(
      (await request(`${path}/return-branch`, { cookie: fixture.customer })).response.status,
      200,
    );
    const returned = await request(`/reservations/admin/${fixture.reservationId}/return`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { odometerKm: 150 },
    });
    assert.equal(returned.response.status, 200);
    assert.equal(getObject(returned.body).status, 'COMPLETED');
    assert.equal(
      getObject(returned.body).afterHoursReturnReportedAt,
      report.afterHoursReturnReportedAt,
    );
    assert.equal(
      (await dataSource.getRepository(Vehicle).findOneByOrFail({ id: fixture.vehicleId })).status,
      VehicleStatus.AVAILABLE,
    );
    assert.equal((await post()).response.status, 200);
  });

  it('rolls back pickup, vehicle history and audit together when a nested service fails', async (t) => {
    assert.ok(app);
    const fixture = await createRentalFixture();
    await dataSource.getRepository(Reservation).update(fixture.reservationId, {
      startAt: new Date(Date.now() - 1000),
    });
    const actor = await dataSource
      .getRepository(User)
      .findOneByOrFail({ email: 'rental-admin@example.com' });
    const historyBefore = await dataSource
      .getRepository(VehicleEvent)
      .countBy({ vehicleId: fixture.vehicleId });
    const auditsBefore = await dataSource.getRepository(AuditLog).count();
    const host = app.get<TransactionHost<TransactionalAdapterTypeOrm>>(TransactionHost);
    const audit = app.get(AuditService);
    const record = audit.record.bind(audit);
    const failure = new Error('Audit storage failed after inserting the event');
    const auditMock = t.mock.method(
      audit,
      'record',
      async (input: Parameters<AuditService['record']>[0]) => {
        assert.equal(host.isTransactionActive(), true);
        await record(input);
        throw failure;
      },
    );
    await assert.rejects(
      app
        .get(RentalLifecycleService)
        .pickupForAdmin(
          fixture.reservationId,
          { odometerKm: 110, documentsVerified: true },
          actor.id,
        ),
      failure,
    );
    assert.equal(host.isTransactionActive(), false);
    assert.equal(host.tx, app.get(DataSource).manager);
    const reservation = await dataSource
      .getRepository(Reservation)
      .findOneByOrFail({ id: fixture.reservationId });
    const vehicle = await dataSource
      .getRepository(Vehicle)
      .findOneByOrFail({ id: fixture.vehicleId });
    assert.equal(reservation.pickupAt, null);
    assert.equal(vehicle.status, VehicleStatus.AVAILABLE);
    assert.equal(vehicle.odometerKm, 100);
    assert.equal(
      await dataSource.getRepository(VehicleEvent).countBy({ vehicleId: fixture.vehicleId }),
      historyBefore,
    );
    assert.equal(await dataSource.getRepository(AuditLog).count(), auditsBefore);

    auditMock.mock.restore();
    await app
      .get(RentalLifecycleService)
      .pickupForAdmin(
        fixture.reservationId,
        { odometerKm: 110, documentsVerified: true },
        actor.id,
      );
    assert.equal(
      (await dataSource.getRepository(Vehicle).findOneByOrFail({ id: fixture.vehicleId })).status,
      VehicleStatus.RENTED,
    );
    assert.equal(
      await dataSource.getRepository(VehicleEvent).countBy({ vehicleId: fixture.vehicleId }),
      historyBefore + 1,
    );
    assert.equal(await dataSource.getRepository(AuditLog).count(), auditsBefore + 1);
  });

  it('keeps concurrent transaction contexts separate and joins nested service transactions', async () => {
    assert.ok(app);
    const host = app.get<TransactionHost<TransactionalAdapterTypeOrm>>(TransactionHost);
    const branches = app.get(BranchesService);
    let entered = 0;
    let release: () => void = () => {
      throw new Error('Barrier not initialized');
    };
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    const connections = new Set<unknown>();
    const failure = new Error('Abort one concurrent operation');
    const results = await Promise.allSettled(
      ['commit', 'rollback'].map((outcome) =>
        host.withTransaction(async () => {
          const transaction = host.tx;
          connections.add(transaction);
          const runner = transaction.queryRunner;
          assert.ok(runner);
          assert.equal(runner.isTransactionActive, true);
          await branches.create({ name: `context-${outcome}` });
          assert.equal(host.tx, transaction);
          entered += 1;
          if (entered === 2) release();
          await barrier;
          assert.equal(host.tx, transaction);
          if (outcome === 'rollback') throw failure;
        }),
      ),
    );
    assert.equal(connections.size, 2);
    assert.equal(results[0]?.status, 'fulfilled');
    assert.equal(results[1]?.status, 'rejected');
    assert.ok(await dataSource.getRepository(Branch).findOneBy({ name: 'context-commit' }));
    assert.equal(
      await dataSource.getRepository(Branch).findOneBy({ name: 'context-rollback' }),
      null,
    );
    assert.equal(host.isTransactionActive(), false);
    assert.equal(host.tx, app.get(DataSource).manager);
  });

  it('reads through the fallback manager without opening a transaction', async (t) => {
    assert.ok(app);
    const host = app.get<TransactionHost<TransactionalAdapterTypeOrm>>(TransactionHost);
    t.mock.method(app.get(DataSource), 'transaction', () => {
      throw new Error('Read started an unexpected transaction');
    });
    assert.equal(host.isTransactionActive(), false);
    assert.deepEqual(await app.get(BranchesService).listActive(), []);
    assert.equal(host.isTransactionActive(), false);
  });

  it('removes legacy financial tables and columns without losing base rental pricing', async () => {
    const tables: Array<{ table_name: string }> = await dataSource.query(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('deposit_applications','reservation_charges','reservation_amendments')",
    );
    assert.deepEqual(tables, []);
    const columns: Array<{ table_name: string; column_name: string }> = await dataSource.query(
      `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'
        AND ((table_name = 'vehicles' AND column_name IN ('depositAmount','includedKmPerDay','extraKmRate','lateReturnHourlyRate'))
          OR (table_name = 'customer_profiles' AND column_name IN ('driverLicenseVerifiedAt','driverLicenseVerifiedBy'))
          OR (table_name = 'reservations' AND column_name IN ('depositAmountSnapshot','includedKmSnapshot','extraKmRateSnapshot','lateReturnHourlyRateSnapshot')))`,
    );
    assert.deepEqual(columns, []);
    const fixture = await createRentalFixture();
    const reservation = getObject(
      (await request(`/reservations/${fixture.reservationId}`, { cookie: fixture.customer })).body,
    );
    assert.equal(reservation.totalPrice, 1000);
    assert.equal(Object.hasOwn(reservation, 'depositAmountSnapshot'), false);
  });

  it('completes a high-mileage return without generating additional rental fees', async () => {
    const fixture = await createRentalFixture();
    await dataSource.query('UPDATE reservations SET "startAt" = $1 WHERE id = $2', [
      new Date(Date.now() - 1000),
      fixture.reservationId,
    ]);
    const pickup = await request(`/reservations/admin/${fixture.reservationId}/pickup`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { documentsVerified: true, odometerKm: 100 },
    });
    assert.equal(pickup.response.status, 200);
    const returned = await request(`/reservations/admin/${fixture.reservationId}/return`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { odometerKm: 15000 },
    });
    assert.equal(returned.response.status, 200);
    assert.equal(getObject(returned.body).status, 'COMPLETED');
    const statement = await request(`/payments/reservations/${fixture.reservationId}/statement`, {
      cookie: fixture.customer,
    });
    assert.equal(statement.response.status, 200);
    assert.equal(getObject(statement.body).amountDue, 1000);
    assert.equal(getObject(statement.body).remainingAmount, 1000);
  });

  it('enforces auth roles ownership and the pickup-return lifecycle', async () => {
    const unauthenticatedFleet = await request('/fleet');
    assert.equal(unauthenticatedFleet.response.status, 401);
    const forgedRegistration = await request('/auth/register', {
      method: 'POST',
      origin: 'https://attacker.example',
      body: { fullName: 'Bad', email: 'bad@example.com', password: 'longer-password' },
    });
    assert.equal(forgedRegistration.response.status, 403);

    const adminCookie = await register('admin-e2e@example.com', 'Admin E2E');
    await dataSource
      .getRepository(User)
      .update({ email: 'admin-e2e@example.com' }, { role: UserRole.ADMIN });

    const branch = await request('/branches', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        name: 'E2E Branch',
        address: 'Test address',
        latitude: 50.2,
        longitude: 15.8,
      },
    });
    assert.equal(branch.response.status, 201);

    const vehicleResult = await request('/fleet', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        make: 'Skoda',
        model: 'Octavia',
        registrationPlate: 'E2E-0001',
        vin: 'tmbjg7ne7l0123456',
        category: 'COMPACT',
        transmission: 'AUTOMATIC',
        fuelType: 'PETROL',
        seats: 5,
        dailyRate: 1000,
        currency: 'CZK',
        status: 'AVAILABLE',
        odometerKm: 100,
        branchName: 'E2E Branch',
        latitude: 50.2,
        longitude: 15.8,
      },
    });
    assert.equal(vehicleResult.response.status, 201);
    const vehicle = getObject(vehicleResult.body);
    const adminUser = await dataSource
      .getRepository(User)
      .findOneByOrFail({ email: 'admin-e2e@example.com' });
    const vehicleId = vehicle.id;
    assert.ok(typeof vehicleId === 'string');
    assert.equal(vehicle.vin, 'TMBJG7NE7L0123456');
    const creationHistory = await request(`/fleet/${vehicleId}/history`, { cookie: adminCookie });
    assert.equal(creationHistory.response.status, 200);
    assert.equal(getObject(getArray(creationHistory.body)[0]).actorUserId, adminUser.id);

    const missingVin = await request('/fleet', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        make: 'Skoda',
        model: 'Fabia',
        registrationPlate: 'E2E-0002',
        category: 'ECONOMY',
        transmission: 'MANUAL',
        fuelType: 'PETROL',
        seats: 5,
        dailyRate: 800,
        odometerKm: 0,
        branchName: 'E2E Branch',
      },
    });
    assert.equal(missingVin.response.status, 400);

    const duplicateVin = await request('/fleet', {
      method: 'POST',
      cookie: adminCookie,
      body: {
        make: 'Skoda',
        model: 'Fabia',
        registrationPlate: 'E2E-0002',
        vin: 'TMBJG7NE7L0123456',
        category: 'ECONOMY',
        transmission: 'MANUAL',
        fuelType: 'PETROL',
        seats: 5,
        dailyRate: 800,
        odometerKm: 0,
        branchName: 'E2E Branch',
      },
    });
    assert.equal(duplicateVin.response.status, 409);

    const publicVehicleResult = await request(`/vehicles/${vehicleId}`);
    assert.equal(publicVehicleResult.response.status, 200);
    const publicVehicle = getObject(publicVehicleResult.body);
    assert.equal('odometerKm' in publicVehicle, false);
    assert.equal('latitude' in publicVehicle, false);
    assert.equal('longitude' in publicVehicle, false);
    assert.equal('status' in publicVehicle, false);
    assert.equal('vin' in publicVehicle, false);

    const customerCookie = await register('customer-e2e@example.com', 'Customer E2E');
    const otherCustomerCookie = await register('other-e2e@example.com', 'Other Customer');

    const forbiddenFleet = await request('/fleet', {
      cookie: customerCookie,
    });
    assert.equal(forbiddenFleet.response.status, 403);
    const crossSiteLogout = await request('/auth/logout', {
      method: 'POST',
      cookie: customerCookie,
      origin: 'https://attacker.example',
    });
    assert.equal(crossSiteLogout.response.status, 403);
    const originlessLogout = await request('/auth/logout', {
      method: 'POST',
      cookie: customerCookie,
      origin: null,
    });
    assert.equal(originlessLogout.response.status, 403);
    const sessionStillValid = await request('/auth/me', { cookie: customerCookie });
    assert.equal(sessionStillValid.response.status, 200);

    const startAt = new Date(Date.now() + 60_000);
    const endAt = new Date(startAt.getTime() + 86_400_000);
    const quoted = await request('/reservations/quote', {
      method: 'POST',
      body: { vehicleId, startAt: startAt.toISOString(), endAt: endAt.toISOString() },
    });
    assert.equal(quoted.response.status, 200);
    assert.equal(getObject(quoted.body).totalPrice, 1000);
    assert.equal(getObject(getObject(quoted.body).vehicle).model, 'Octavia');
    assert.match(getObject(quoted.body).fingerprint as string, /^[a-f0-9]{64}$/);

    const missingConfirmation = await request('/reservations', {
      method: 'POST',
      cookie: customerCookie,
      body: { vehicleId, startAt: startAt.toISOString(), endAt: endAt.toISOString() },
    });
    assert.equal(missingConfirmation.response.status, 400);

    const created = await request('/reservations', {
      method: 'POST',
      cookie: customerCookie,
      idempotencyKey: 'booking-retry-e2e',
      body: {
        vehicleId,
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        quoteFingerprint: getObject(quoted.body).fingerprint,
      },
    });
    assert.equal(created.response.status, 201);
    const reservation = getObject(created.body);
    const retry = await request('/reservations', {
      method: 'POST',
      cookie: customerCookie,
      idempotencyKey: 'booking-retry-e2e',
      body: {
        vehicleId,
        startAt: startAt.toISOString(),
        endAt: endAt.toISOString(),
        quoteFingerprint: getObject(quoted.body).fingerprint,
      },
    });
    assert.equal(retry.response.status, 201);
    assert.equal(getObject(retry.body).id, reservation.id);
    const changedRetry = await request('/reservations', {
      method: 'POST',
      cookie: customerCookie,
      idempotencyKey: 'booking-retry-e2e',
      body: {
        vehicleId,
        startAt: startAt.toISOString(),
        endAt: new Date(endAt.getTime() + 86_400_000).toISOString(),
        quoteFingerprint: getObject(quoted.body).fingerprint,
      },
    });
    assert.equal(changedRetry.response.status, 409);
    const reservationId = reservation.id;
    assert.ok(typeof reservationId === 'string');
    assert.equal(getObject(reservation.vehicle).model, 'Octavia');
    const blockedEdit = await request(`/fleet/${vehicleId}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { seats: 4 },
    });
    assert.equal(blockedEdit.response.status, 409);

    const otherCancel = await request(`/reservations/${reservationId}/cancel`, {
      method: 'PATCH',
      cookie: otherCustomerCookie,
    });
    assert.equal(otherCancel.response.status, 404);

    const ownReservations = await request('/reservations', {
      cookie: customerCookie,
    });
    assert.equal(ownReservations.response.status, 200);
    assert.equal(getArray(ownReservations.body).length, 1);

    await verifyRentalLicense(customerCookie);
    // Move the reservation start into the past to exercise its pickup lifecycle.
    await dataSource.query('UPDATE reservations SET "startAt" = $1 WHERE id = $2', [
      new Date(Date.now() - 1_000),
      reservationId,
    ]);

    const pickup = await request(`/reservations/admin/${reservationId}/pickup`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { documentsVerified: true, odometerKm: 100 },
    });
    assert.equal(pickup.response.status, 200);

    const returned = await request(`/reservations/admin/${reservationId}/return`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { odometerKm: 125 },
    });
    assert.equal(returned.response.status, 200);
    assert.equal(getObject(returned.body).status, 'COMPLETED');
    const completedHistory = await request(`/fleet/${vehicleId}/history`, { cookie: adminCookie });
    assert.equal(completedHistory.response.status, 200);
    const history = getArray(completedHistory.body).map(getObject);
    assert.equal(history.length, 3);
    assert.equal(
      history.every((event) => event.actorUserId === adminUser.id),
      true,
    );

    const customerAudit = await request('/admin/audit', { cookie: customerCookie });
    assert.equal(customerAudit.response.status, 403);
    const anonymousAudit = await request('/admin/audit');
    assert.equal(anonymousAudit.response.status, 401);
    const invalidAudit = await request('/admin/audit?limit=101', { cookie: adminCookie });
    assert.equal(invalidAudit.response.status, 400);
    const adminAudit = await request('/admin/audit?page=1&limit=2&source=REST', {
      cookie: adminCookie,
    });
    assert.equal(adminAudit.response.status, 200);
    const auditPage = getArray(adminAudit.body).map(getObject);
    assert.equal(auditPage.length, 2);
    assert.equal(
      auditPage.every((entry) => entry.actorUserId === adminUser.id),
      true,
    );

    const maintenanceStart = new Date(Date.now() + 6 * 86_400_000);
    const maintenanceEnd = new Date(maintenanceStart.getTime() + 86_400_000);
    const maintenanceCreated = await request(
      `/reservations/admin/vehicles/${vehicleId}/maintenance`,
      {
        method: 'POST',
        cookie: adminCookie,
        body: {
          startAt: maintenanceStart.toISOString(),
          endAt: maintenanceEnd.toISOString(),
          reason: 'Brake inspection',
        },
      },
    );
    assert.equal(maintenanceCreated.response.status, 201);
    const maintenanceId = getObject(maintenanceCreated.body).id;
    assert.ok(typeof maintenanceId === 'string');

    // Simulate an already started maintenance interval: dashboard statistics
    // must account for the calendar block, not only the static vehicle status.
    await dataSource.query('UPDATE vehicle_blocks SET "startAt" = $1, "endAt" = $2 WHERE id = $3', [
      new Date(Date.now() - 86_400_000),
      new Date(Date.now() + 86_400_000),
      maintenanceId,
    ]);
    const duringMaintenance = await request('/admin/dashboard', { cookie: adminCookie });
    assert.equal(duringMaintenance.response.status, 200);
    assert.equal(getObject(duringMaintenance.body).maintenanceVehicles, 1);
    assert.equal(getObject(duringMaintenance.body).availableVehicles, 0);
    await dataSource.query('UPDATE vehicle_blocks SET "startAt" = $1, "endAt" = $2 WHERE id = $3', [
      maintenanceStart,
      maintenanceEnd,
      maintenanceId,
    ]);

    const maintenanceDeleted = await request(
      `/reservations/admin/vehicles/${vehicleId}/maintenance/${maintenanceId}`,
      {
        method: 'DELETE',
        cookie: adminCookie,
      },
    );
    assert.equal(maintenanceDeleted.response.status, 204);
    const deletionAudit = await request('/admin/audit?action=delete_vehicle_maintenance', {
      cookie: adminCookie,
    });
    assert.equal(deletionAudit.response.status, 200);
    const auditItem = getObject(getArray(deletionAudit.body)[0]);
    const deletedMetadata = getObject(auditItem.metadata);
    assert.equal(deletedMetadata.reason, 'Brake inspection');
    assert.equal(deletedMetadata.vehicleId, vehicleId);
    assert.equal(deletedMetadata.startAt, maintenanceStart.toISOString());
    assert.equal(deletedMetadata.endAt, maintenanceEnd.toISOString());

    const updatedVehicle = await request(`/fleet/${vehicleId}`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { model: 'Superb', dailyRate: 1350 },
    });
    assert.equal(updatedVehicle.response.status, 200);
    const bookedHistory = await request('/reservations', { cookie: customerCookie });
    const oldVehicle = getObject(getObject(getArray(bookedHistory.body)[0]).vehicle);
    assert.equal(oldVehicle.model, 'Octavia');
    assert.equal(oldVehicle.dailyRate, 1000);

    const futureStart = new Date(Date.now() + 2 * 86_400_000);
    const futureEnd = new Date(Date.now() + 3 * 86_400_000);
    const futureQuote = await request('/reservations/quote', {
      method: 'POST',
      body: { vehicleId, startAt: futureStart.toISOString(), endAt: futureEnd.toISOString() },
    });
    assert.equal(futureQuote.response.status, 200);
    assert.equal(getObject(futureQuote.body).totalPrice, 1350);

    const futureReservation = await request('/reservations', {
      method: 'POST',
      cookie: customerCookie,
      body: {
        vehicleId,
        startAt: futureStart.toISOString(),
        endAt: futureEnd.toISOString(),
        quoteFingerprint: getObject(futureQuote.body).fingerprint,
      },
    });
    assert.equal(futureReservation.response.status, 201);
    assert.equal(getObject(getObject(futureReservation.body).vehicle).model, 'Superb');
    const futureReservationId = getObject(futureReservation.body).id;
    assert.ok(typeof futureReservationId === 'string');

    const cancelled = await request(`/reservations/${futureReservationId}/cancel`, {
      method: 'PATCH',
      cookie: customerCookie,
    });
    assert.equal(cancelled.response.status, 200);
    assert.equal(getObject(cancelled.body).status, 'CANCELLED');

    const logout = await request('/auth/logout', {
      method: 'POST',
      cookie: customerCookie,
    });
    assert.equal(logout.response.status, 204);

    const afterLogout = await request('/auth/me', {
      cookie: customerCookie,
    });
    assert.equal(afterLogout.response.status, 401);
  });
  it('records rental payments and concurrent refund limits', async () => {
    const fixture = await createRentalFixture();
    const cardThroughOfficeForm = await request('/payments', {
      method: 'POST',
      cookie: fixture.admin,
      body: { reservationId: fixture.reservationId, method: 'CARD', amount: 300 },
    });
    assert.equal(cardThroughOfficeForm.response.status, 400);
    const payment = await request('/payments', {
      method: 'POST',
      cookie: fixture.admin,
      body: { reservationId: fixture.reservationId, method: 'CASH', amount: 300 },
    });
    assert.equal(payment.response.status, 201);
    const id = getObject(payment.body).id;
    assert.ok(typeof id === 'string');
    assert.equal(getObject(payment.body).currency, 'CZK');
    assert.equal(getObject(payment.body).status, 'PAID');
    await assert.rejects(dataSource.query('DELETE FROM payments WHERE id = $1', [id]), (error) =>
      hasConstraint(error, 'payment_immutable'),
    );
    const recorder = await dataSource
      .getRepository(User)
      .findOneByOrFail({ email: 'rental-admin@example.com' });
    await assert.rejects(
      dataSource.query(
        `INSERT INTO payments ("reservationId", kind, status, method, amount, currency, "recordedBy")
      VALUES ($1, 'RENTAL', 'PENDING', 'CARD', 'NaN', 'CZK', $2)`,
        [fixture.reservationId, recorder.id],
      ),
      (error) => hasConstraint(error, 'chk_payment_amount'),
    );
    const refunds = await Promise.all(
      [200, 200].map((amount) =>
        request(`/payments/${id}/refunds`, {
          method: 'POST',
          cookie: fixture.admin,
          body: { amount },
        }),
      ),
    );
    assert.deepEqual(refunds.map((result) => result.response.status).sort(), [201, 409]);
    const last = await request(`/payments/${id}/refunds`, {
      method: 'POST',
      cookie: fixture.admin,
      body: { amount: 100 },
    });
    assert.equal(last.response.status, 201);
    const tooMuch = await request(`/payments/${id}/refunds`, {
      method: 'POST',
      cookie: fixture.admin,
      body: { amount: 0.01 },
    });
    assert.equal(tooMuch.response.status, 409);
    const immutable = await request(`/payments/${id}/status`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { status: 'FAILED' },
    });
    assert.equal(immutable.response.status, 409);
    const unsupportedPaymentKind = await request('/payments', {
      method: 'POST',
      cookie: fixture.admin,
      body: { reservationId: fixture.reservationId, kind: 'INVALID', method: 'CASH', amount: 5000 },
    });
    assert.equal(unsupportedPaymentKind.response.status, 400);
    const overpayment = await request('/payments', {
      method: 'POST',
      cookie: fixture.admin,
      body: {
        reservationId: fixture.reservationId,
        method: 'BANK_TRANSFER',
        amount: 1000.01,
      },
    });
    assert.equal(overpayment.response.status, 409);
    assert.equal(getObject(overpayment.body).code, 'PAYMENT_EXCEEDS_REMAINING');
    assert.equal(
      (
        await request(`/payments/reservations/${fixture.reservationId}`, {
          cookie: fixture.customer,
        })
      ).response.status,
      200,
    );
    const page = await request(`/payments/reservations/${fixture.reservationId}?page=1&limit=1`, {
      cookie: fixture.customer,
    });
    assert.equal(page.response.status, 200);
    const pageBody = getObject(page.body);
    assert.equal(pageBody.page, 1);
    assert.equal(pageBody.limit, 1);
    assert.equal(pageBody.total, 3);
    assert.ok(Array.isArray(pageBody.items));
    assert.equal(pageBody.items.length, 1);
    const uncounted = await request(
      `/payments/reservations/${fixture.reservationId}?page=1&limit=1&includeTotal=false`,
      { cookie: fixture.customer },
    );
    const uncountedBody = getObject(uncounted.body);
    assert.equal(uncountedBody.total, null);
    assert.equal(uncountedBody.hasMore, true);
    assert.ok(Array.isArray(uncountedBody.items));
    assert.equal(uncountedBody.items.length, 1);
    const uncountedLast = await request(
      `/payments/reservations/${fixture.reservationId}?page=3&limit=1&includeTotal=false`,
      { cookie: fixture.customer },
    );
    assert.equal(getObject(uncountedLast.body).hasMore, false);
    const secondPage = await request(
      `/payments/reservations/${fixture.reservationId}?page=2&limit=1`,
      { cookie: fixture.customer },
    );
    const secondItems = getObject(secondPage.body).items;
    assert.ok(Array.isArray(secondItems));
    assert.notEqual(getObject(secondItems[0]).id, getObject(pageBody.items[0]).id);
    const statement = await request(`/payments/reservations/${fixture.reservationId}/statement`, {
      cookie: fixture.customer,
    });
    assert.equal(getObject(statement.body).paidAmount, 0);
    assert.equal(getObject(statement.body).remainingAmount, 1000);
    assert.equal(
      (
        await request(`/payments/reservations/${fixture.reservationId}?page=10001`, {
          cookie: fixture.customer,
        })
      ).response.status,
      400,
    );
    const other = await register('other-payment@example.com', 'Other Customer');
    assert.equal(
      (await request(`/payments/reservations/${fixture.reservationId}`, { cookie: other })).response
        .status,
      404,
    );
    assert.equal(
      (
        await request('/payments', {
          method: 'POST',
          cookie: fixture.customer,
          body: { reservationId: fixture.reservationId, method: 'CASH', amount: 1 },
        })
      ).response.status,
      403,
    );
  });

  it('preserves branch identifiers and snapshots and records a one-way handover', async () => {
    const fixture = await createRentalFixture(true);
    const rename = await request('/branches/Rental%20start', {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { name: 'Renamed start' },
    });
    assert.equal(rename.response.status, 200);
    assert.equal(getObject(rename.body).id, fixture.pickupBranchId);
    const vehicle = await request(`/fleet/${fixture.vehicleId}`, { cookie: fixture.admin });
    assert.equal(getObject(vehicle.body).branchName, 'Renamed start');
    const reservation = await request(`/reservations/${fixture.reservationId}`, {
      cookie: fixture.customer,
    });
    assert.equal(getObject(reservation.body).pickupBranchNameSnapshot, 'Rental start');
    await dataSource.query(
      `UPDATE reservations SET "startAt" = CURRENT_TIMESTAMP - interval '1 minute', "endAt" = CURRENT_TIMESTAMP + interval '23 hours 59 minutes' WHERE id = $1`,
      [fixture.reservationId],
    );
    const pickup = await request(`/reservations/admin/${fixture.reservationId}/pickup`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: {
        documentsVerified: true,
        odometerKm: 100,
        fuelPercent: 80,
        conditionNotes: 'Scratch on rear bumper',
      },
    });
    assert.equal(pickup.response.status, 200);
    const invalidReturn = await request(`/reservations/admin/${fixture.reservationId}/return`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { odometerKm: 150, fuelPercent: 101 },
    });
    assert.equal(invalidReturn.response.status, 400);
    const returned = await request(`/reservations/admin/${fixture.reservationId}/return`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { odometerKm: 150, fuelPercent: 60, conditionNotes: 'No new damage' },
    });
    assert.equal(returned.response.status, 200);
    assert.equal(getObject(returned.body).pickupFuelPercent, 80);
    assert.equal(getObject(returned.body).returnFuelPercent, 60);
    assert.equal(getObject(returned.body).returnConditionNotes, 'No new damage');
    const moved = await request(`/fleet/${fixture.vehicleId}`, { cookie: fixture.admin });
    assert.equal(getObject(moved.body).branchName, 'Rental destination');
    assert.equal(getObject(moved.body).latitude, null);
    assert.equal(getObject(moved.body).status, 'AVAILABLE');
  });
  it('stores completed service history, preserves it after block deletion and rolls back invalid mileage', async () => {
    const fixture = await createRentalFixture();
    const completedAt = new Date(Date.now() - 86400000);
    const block = await dataSource.getRepository(VehicleBlock).save({
      vehicleId: fixture.vehicleId,
      startAt: new Date(completedAt.getTime() - 3600000),
      endAt: completedAt,
      reason: 'Oil change',
    });
    const input = {
      vehicleBlockId: block.id,
      completedAt: completedAt.toISOString(),
      result: 'Oil and filter replaced',
      provider: 'School workshop',
      cost: 1500,
      odometerKm: 100,
    };
    const endpoint = `/fleet/${fixture.vehicleId}/service-records`;
    assert.equal(
      (await request(endpoint, { method: 'POST', cookie: fixture.customer, body: input })).response
        .status,
      403,
    );
    const record = await request(endpoint, { method: 'POST', cookie: fixture.admin, body: input });
    assert.equal(record.response.status, 201);
    const recordId = getObject(record.body).id;
    assert.ok(typeof recordId === 'string');
    assert.equal(getObject(record.body).currency, 'CZK');
    assert.equal(getObject(record.body).vehicleBlockId, block.id);
    assert.equal(
      (
        await request(endpoint, {
          method: 'POST',
          cookie: fixture.admin,
          body: { ...input, odometerKm: 200 },
        })
      ).response.status,
      409,
    );
    assert.equal(
      getObject((await request(`/fleet/${fixture.vehicleId}`, { cookie: fixture.admin })).body)
        .odometerKm,
      100,
    );
    assert.equal(
      (
        await request(endpoint, {
          method: 'POST',
          cookie: fixture.admin,
          body: {
            ...input,
            vehicleBlockId: undefined,
            completedAt: new Date(Date.now() + 86400000).toISOString(),
          },
        })
      ).response.status,
      400,
    );
    assert.equal(
      (
        await request(endpoint, {
          method: 'POST',
          cookie: fixture.admin,
          body: {
            ...input,
            vehicleBlockId: undefined,
            completedAt: new Date(Date.now() - 1000).toISOString(),
            odometerKm: 90,
          },
        })
      ).response.status,
      409,
    );
    assert.equal(
      (
        await request(`/reservations/admin/vehicles/${fixture.vehicleId}/maintenance/${block.id}`, {
          method: 'DELETE',
          cookie: fixture.admin,
        })
      ).response.status,
      204,
    );
    const history = await request(endpoint, { cookie: fixture.admin });
    assert.equal(history.response.status, 200);
    const entries = getArray(history.body);
    assert.equal(entries.length, 1);
    assert.equal(getObject(entries[0]).vehicleBlockId, null);
    assert.equal(getObject(entries[0]).result, input.result);
    await assert.rejects(
      dataSource.query('DELETE FROM vehicle_service_records WHERE id = $1', [recordId]),
      (error) => hasConstraint(error, 'service_immutable'),
    );
  });
  it('preserves substring and cross-field reservation searches with count-free navigation', async () => {
    const fixture = await createRentalFixture();
    for (const query of ['Octavia', 'rental-customer', 'example.com Skoda', '%Oct_via', 'xy']) {
      const result = await request(
        `/reservations/admin?includeTotal=false&limit=1&query=${encodeURIComponent(query)}`,
        { cookie: fixture.admin },
      );
      assert.equal(result.response.status, 200);
      const body = getObject(result.body);
      assert.equal(body.total, null);
      assert.equal(body.hasMore, false);
      assert.ok(Array.isArray(body.items));
      assert.equal(body.items.length, query === 'xy' ? 0 : 1);
    }
    await dataSource.query('UPDATE vehicles SET model = $1 WHERE id = $2', [
      'NewSearchModel',
      fixture.vehicleId,
    ]);
    const updated = await request('/reservations/admin?query=NewSearchModel', {
      cookie: fixture.admin,
    });
    const items = getObject(updated.body).items;
    assert.ok(Array.isArray(items));
    assert.equal(items.length, 1);
  });

  it('finds Citroën with and without diacritics through public, availability and admin APIs', async () => {
    const fixture = await createRentalFixture();
    await dataSource
      .getRepository(Vehicle)
      .update(fixture.vehicleId, { make: 'Citroën', model: 'Berlingo' });
    const start = new Date(Date.now() + 10 * 86400000);
    const end = new Date(start.getTime() + 86400000);
    const dates = new URLSearchParams({ startAt: start.toISOString(), endAt: end.toISOString() });
    for (const query of ['Citroën', 'Citroen', 'CITROËN', 'Citroe\u0308n', 'Citroen Berlingo']) {
      for (const path of ['/vehicles?', `/reservations/availability?${dates}&`, '/fleet?']) {
        const result = await request(`${path}query=${encodeURIComponent(query)}`, {
          cookie: fixture.admin,
        });
        assert.equal(result.response.status, 200);
        assert.deepEqual(
          getArray(result.body).map((item) => getObject(item).id),
          [fixture.vehicleId],
        );
      }
    }
  });

  it('returns an advisory quote while another transaction holds the vehicle write lock', async () => {
    const fixture = await createRentalFixture();
    const blocker = dataSource.createQueryRunner();
    await blocker.connect();
    await blocker.startTransaction();
    try {
      await blocker.query('SELECT id FROM vehicles WHERE id = $1 FOR UPDATE', [fixture.vehicleId]);
      const start = Date.now() + 3 * 86400000;
      const quote = await request('/reservations/quote', {
        method: 'POST',
        body: {
          vehicleId: fixture.vehicleId,
          startAt: new Date(start).toISOString(),
          endAt: new Date(start + 86400000).toISOString(),
        },
      });
      assert.equal(quote.response.status, 200);
    } finally {
      await blocker.rollbackTransaction();
      await blocker.release();
    }
  });

  it('validates licence expiry in the configured database business time zone', async () => {
    const fixture = await createRentalFixture();
    for (const zone of ['America/Los_Angeles', 'Europe/Prague']) {
      const runner = dataSource.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      try {
        await runner.query("SELECT set_config('hurtz.business_time_zone', $1, true)", [zone]);
        const update = () =>
          runner.query(
            'UPDATE reservations SET "pickupAt" = $1, "pickupOdometerKm" = 100 WHERE id = $2',
            ['2031-01-01T01:00:00Z', fixture.reservationId],
          );
        if (zone === 'America/Los_Angeles') await update();
        else
          await assert.rejects(update, (error) => hasConstraint(error, 'driver_snapshot_required'));
      } finally {
        await runner.rollbackTransaction();
        await runner.release();
      }
    }
  });

  it('keeps an early pickup unavailable before its planned start through REST and database writes', async () => {
    const fixture = await createRentalFixture();
    const { end: todayEnd } = getLocalDayBounds(new Date(), 'Europe/Prague');
    const plannedStart = new Date(Math.min(Date.now() + 3 * 3600000, todayEnd.getTime() - 60000));
    await dataSource.query('UPDATE reservations SET "startAt" = $1 WHERE id = $2', [
      plannedStart,
      fixture.reservationId,
    ]);
    const pickup = await request(`/reservations/admin/${fixture.reservationId}/pickup`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { documentsVerified: true, odometerKm: 100 },
    });
    assert.equal(pickup.response.status, 200);
    assert.equal(getObject(pickup.body).startAt, plannedStart.toISOString());
    const startAt = new Date(Date.now() + 30 * 60000);
    const endAt = new Date(startAt.getTime() + 3600000);
    const available = await request(
      `/reservations/availability?startAt=${startAt.toISOString()}&endAt=${endAt.toISOString()}`,
    );
    assert.equal(available.response.status, 200);
    assert.deepEqual(getObject(available.body).items, []);
    const quote = await request('/reservations/quote', {
      method: 'POST',
      body: { vehicleId: fixture.vehicleId, startAt, endAt },
    });
    assert.equal(quote.response.status, 409);
    assert.equal(getObject(quote.body).code, 'RESERVATION_OVERLAP');

    const reservations = dataSource.getRepository(Reservation);
    const original = await reservations.findOneByOrFail({ id: fixture.reservationId });
    await assert.rejects(
      reservations.save(
        reservations.create({
          ...original,
          id: undefined,
          reservationNumber: undefined,
          startAt,
          endAt,
          pickupAt: null,
          pickupOdometerKm: null,
          driverVerificationSnapshot: null,
        }),
      ),
      (error) => hasConstraint(error, 'reservations_no_overlap'),
    );
    const blocks = dataSource.getRepository(VehicleBlock);
    await assert.rejects(
      blocks.save(
        blocks.create({
          vehicleId: fixture.vehicleId,
          startAt,
          endAt,
          reason: 'Early pickup conflict',
        }),
      ),
      (error) => hasConstraint(error, 'rental_calendar_no_overlap'),
    );
  });

  it('blocks pickup without category B and leaves vehicle and reservation untouched', async () => {
    const fixture = await createRentalFixture();
    await dataSource.query('UPDATE reservations SET "startAt" = $1 WHERE id = $2', [
      new Date(Date.now() - 1000),
      fixture.reservationId,
    ]);
    const pickup = () =>
      request(`/reservations/admin/${fixture.reservationId}/pickup`, {
        method: 'PATCH',
        cookie: fixture.admin,
        body: { documentsVerified: true, odometerKm: 100 },
      });

    await request('/customers/me', {
      method: 'PATCH',
      cookie: fixture.customer,
      body: { driverLicenseCategories: ['A'] },
    });
    assert.equal((await pickup()).response.status, 409);
    assert.equal(
      getObject((await request(`/fleet/${fixture.vehicleId}`, { cookie: fixture.admin })).body)
        .status,
      'AVAILABLE',
    );
    assert.equal(
      getObject(
        (await request(`/reservations/${fixture.reservationId}`, { cookie: fixture.customer }))
          .body,
      ).pickupAt,
      null,
    );
    await verifyRentalLicense(fixture.customer);
    assert.equal((await pickup()).response.status, 200);
  });

  it('books a future pickup at the previous return branch and protects cancellation dependencies', async () => {
    const fixture = await createRentalFixture(true);
    const first = getObject(
      (await request(`/reservations/${fixture.reservationId}`, { cookie: fixture.customer })).body,
    );
    assert.ok(typeof first.endAt === 'string' && typeof first.returnBranchId === 'string');
    const input = {
      vehicleId: fixture.vehicleId,
      startAt: first.endAt,
      endAt: new Date(new Date(first.endAt).getTime() + 86400000).toISOString(),
      pickupBranchId: first.returnBranchId,
    };
    const quote = await request('/reservations/quote', { method: 'POST', body: input });
    assert.equal(quote.response.status, 200);
    assert.equal(getObject(quote.body).pickupBranchId, first.returnBranchId);
    const available = await request(
      `/reservations/availability?startAt=${encodeURIComponent(input.startAt)}&endAt=${encodeURIComponent(input.endAt)}&branch=Rental%20destination`,
    );
    assert.equal(available.response.status, 200);
    const vehicles = getArray(available.body);
    assert.equal(vehicles.length, 1);
    assert.equal(getObject(vehicles[0]).branchName, 'Rental destination');
    const next = await request('/reservations', {
      method: 'POST',
      cookie: fixture.customer,
      body: { ...input, quoteFingerprint: getObject(quote.body).fingerprint },
    });
    assert.equal(next.response.status, 201);
    const nextId = getObject(next.body).id;
    const cancelFirst = () =>
      request(`/reservations/${fixture.reservationId}/cancel`, {
        method: 'PATCH',
        cookie: fixture.customer,
        body: { reason: 'Change of plans' },
      });
    assert.equal((await cancelFirst()).response.status, 409);
    await assert.rejects(
      dataSource.query("UPDATE reservations SET status = 'CANCELLED' WHERE id = $1", [
        fixture.reservationId,
      ]),
      (error) => hasConstraint(error, 'rental_branch_itinerary'),
    );
    assert.equal(
      (
        await request(`/reservations/${String(nextId)}/cancel`, {
          method: 'PATCH',
          cookie: fixture.customer,
        })
      ).response.status,
      200,
    );
    const cancelled = await cancelFirst();
    assert.equal(cancelled.response.status, 200);
    assert.equal(getObject(cancelled.body).cancellationReason, 'Change of plans');
    assert.ok(typeof getObject(cancelled.body).cancelledAt === 'string');
    const retry = await cancelFirst();
    assert.equal(getObject(retry.body).cancelledAt, getObject(cancelled.body).cancelledAt);
  });

  it('stores ordered URL galleries and enforces admin access and validation', async () => {
    const fixture = await createRentalFixture();
    const endpoint = `/fleet/${fixture.vehicleId}/images`;
    const input = {
      images: [
        { url: 'https://example.com/front.jpg', description: ' Front view ' },
        { url: 'https://example.com/rear.jpg', description: 'Rear view' },
      ],
    };
    assert.equal(
      (await request(endpoint, { method: 'PUT', cookie: fixture.customer, body: input })).response
        .status,
      403,
    );
    for (const images of [
      [{ url: 'javascript:alert(1)', description: 'Front' }],
      [{ url: 'https://example.com/a.jpg', description: '   ' }],
      [{ url: 'https://user:password@example.com/a.jpg', description: 'Front' }],
      Array.from({ length: 21 }, () => input.images[0]),
    ]) {
      assert.equal(
        (await request(endpoint, { method: 'PUT', cookie: fixture.admin, body: { images } }))
          .response.status,
        400,
      );
    }
    const saved = await request(endpoint, { method: 'PUT', cookie: fixture.admin, body: input });
    assert.equal(saved.response.status, 200);
    assert.ok(Array.isArray(saved.body));
    assert.equal(getObject(saved.body[0]).position, 0);
    assert.equal(getObject(saved.body[0]).description, 'Front view');
    const publicImages = await request(`/vehicles/${fixture.vehicleId}/images`);
    assert.deepEqual(publicImages.body, saved.body);
    const reverse = await request(endpoint, {
      method: 'PUT',
      cookie: fixture.admin,
      body: { images: [...input.images].reverse() },
    });
    assert.equal(reverse.response.status, 200);
    assert.ok(Array.isArray(reverse.body));
    assert.equal(getObject(reverse.body[0]).url, input.images[1]?.url);
    assert.equal(
      (await request(endpoint, { method: 'PUT', cookie: fixture.admin, body: { images: [] } }))
        .response.status,
      200,
    );
    assert.deepEqual((await request(`/vehicles/${fixture.vehicleId}/images`)).body, []);
  });

  it('stores optional birth dates and rejects invalid or future dates in the API and database', async () => {
    const customer = await register('birth-date@example.com', 'Birth Date Customer');
    const account = getObject((await request('/auth/me', { cookie: customer })).body);
    assert.equal(
      getObject((await request('/customers/me', { cookie: customer })).body).dateOfBirth,
      null,
    );
    const saved = await request('/customers/me', {
      method: 'PATCH',
      cookie: customer,
      body: { dateOfBirth: '2000-02-29' },
    });
    assert.equal(saved.response.status, 200);
    assert.equal(getObject(saved.body).dateOfBirth, '2000-02-29');
    for (const dateOfBirth of ['2001-02-29', '2000-02-29T12:00:00Z', '2999-01-01']) {
      assert.equal(
        (
          await request('/customers/me', {
            method: 'PATCH',
            cookie: customer,
            body: { dateOfBirth },
          })
        ).response.status,
        400,
      );
    }
    await assert.rejects(
      dataSource.query('UPDATE customer_profiles SET "dateOfBirth" = $1 WHERE "userId" = $2', [
        '2999-01-01',
        account.id,
      ]),
      (error) => hasConstraint(error, 'chk_customer_birth_date'),
    );
    const cleared = await request('/customers/me', {
      method: 'PATCH',
      cookie: customer,
      body: { dateOfBirth: null },
    });
    assert.equal(cleared.response.status, 200);
    assert.equal(getObject(cleared.body).dateOfBirth, null);
  });

  it('generates unique immutable human-readable reservation numbers under concurrent inserts', async () => {
    const fixture = await createRentalFixture();
    const repository = dataSource.getRepository(Reservation);
    const original = await repository.findOneByOrFail({ id: fixture.reservationId });
    const { id, reservationNumber, ...booking } = original;
    assert.equal(id, fixture.reservationId);
    assert.match(reservationNumber, /^HZ-[0-9]+$/);
    assert.equal(
      getObject((await request(`/reservations/${id}`, { cookie: fixture.customer })).body)
        .reservationNumber,
      reservationNumber,
    );
    const bookings = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        repository.save(
          repository.create({
            ...booking,
            startAt: new Date(original.startAt.getTime() + (index + 1) * 7 * 86400000),
            endAt: new Date(original.endAt.getTime() + (index + 1) * 7 * 86400000),
          }),
        ),
      ),
    );
    assert.equal(
      new Set([reservationNumber, ...bookings.map((value) => value.reservationNumber)]).size,
      7,
    );
    await assert.rejects(
      dataSource.query('UPDATE reservations SET "reservationNumber" = $1 WHERE id = $2', [
        'HZ-42',
        id,
      ]),
      (error) => hasConstraint(error, 'reservation_number_immutable'),
    );
  });

  it('matches PostgreSQL local day bounds and rental billing across both DST transitions', async () => {
    const timeZone = 'Europe/Prague';
    for (const [startAt, endAt, elapsedHours] of [
      [new Date('2026-03-28T09:00:00Z'), new Date('2026-03-29T08:00:00Z'), 23],
      [new Date('2026-10-24T08:00:00Z'), new Date('2026-10-25T09:00:00Z'), 25],
    ] as const) {
      const rows: unknown = await dataSource.query(
        `SELECT local_midnight AT TIME ZONE $3 AS start,
                (local_midnight + interval '1 day') AT TIME ZONE $3 AS end,
                ceil(extract(epoch FROM (local_end - local_start)) / 86400)::integer AS days
         FROM (
           SELECT $1::timestamptz AT TIME ZONE $3 AS local_start,
                  $2::timestamptz AT TIME ZONE $3 AS local_end,
                  date_trunc('day', $2::timestamptz AT TIME ZONE $3) AS local_midnight
         ) AS times`,
        [startAt, endAt, timeZone],
      );
      assert.ok(Array.isArray(rows));
      const expected = getObject(rows[0]);
      const bounds = getLocalDayBounds(endAt, timeZone);
      assert.deepEqual(bounds, { start: expected.start, end: expected.end });
      assert.equal((bounds.end.getTime() - bounds.start.getTime()) / 3_600_000, elapsedHours);
      assert.equal(getRentalDays(startAt, endAt, timeZone), expected.days);
      assert.equal(expected.days, 1);
    }
  });

  it('validates weekly opening hours and enforces branch-local planned pickup and return times', async () => {
    const fixture = await createRentalFixture();
    const mondays: unknown = await dataSource.query(`
      SELECT (date_trunc('week', CURRENT_TIMESTAMP AT TIME ZONE 'Europe/Prague')
        + weeks * interval '1 week' + interval '8 hours') AT TIME ZONE 'Europe/Prague' AS opening
      FROM generate_series(2, 5) AS weeks ORDER BY weeks
    `);
    assert.ok(Array.isArray(mondays));
    const mondayAt = (week: number, minutesSinceOpening = 0) => {
      const opening = getObject(mondays[week]).opening;
      assert.ok(opening instanceof Date);
      return new Date(opening.getTime() + minutesSinceOpening * 60_000).toISOString();
    };
    const hours = [
      { dayOfWeek: 1, opensAt: '08:00', closesAt: '12:00' },
      { dayOfWeek: 1, opensAt: '13:00', closesAt: '18:00' },
    ];
    const saved = await request('/branches/Rental%20start', {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { openingHours: hours, timeZone: 'Europe/Prague', afterHoursReturnInstructions: null },
    });
    assert.equal(saved.response.status, 200);
    assert.deepEqual(getObject(saved.body).openingHours, hours);
    assert.equal(getObject(saved.body).timeZone, 'Europe/Prague');
    for (const openingHours of [
      [{ dayOfWeek: 1, opensAt: '10:00', closesAt: '09:00' }],
      [...hours, { dayOfWeek: 1, opensAt: '11:00', closesAt: '14:00' }],
      [{ dayOfWeek: 1, opensAt: '08:00', closesAt: '09:00', unknown: true }],
      [{ dayOfWeek: 1, opensAt: null, closesAt: '09:00' }],
    ]) {
      assert.equal(
        (
          await request('/branches/Rental%20start', {
            method: 'PATCH',
            cookie: fixture.admin,
            body: { openingHours },
          })
        ).response.status,
        400,
      );
      await assert.rejects(
        dataSource.query('UPDATE branches SET "openingHours" = $1::jsonb WHERE id = $2', [
          JSON.stringify(openingHours),
          fixture.pickupBranchId,
        ]),
        (error) => hasConstraint(error, 'chk_branch_opening_hours'),
      );
    }
    assert.equal(
      (
        await request('/branches/Rental%20start', {
          method: 'PATCH',
          cookie: fixture.admin,
          body: { timeZone: 'Invalid/Zone' },
        })
      ).response.status,
      400,
    );
    await assert.rejects(
      dataSource.query('UPDATE branches SET "timeZone" = $1 WHERE id = $2', [
        'Invalid/Zone',
        fixture.pickupBranchId,
      ]),
      (error) => hasConstraint(error, 'chk_branch_time_zone'),
    );
    const destinationRows: unknown = await dataSource.query(
      'SELECT id FROM branches WHERE name = $1',
      ['Rental destination'],
    );
    assert.ok(Array.isArray(destinationRows));
    const destinationId = getObject(destinationRows[0]).id;
    const closedDestination = await request('/branches/Rental%20destination', {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { openingHours: [], afterHoursReturnInstructions: null },
    });
    assert.equal(closedDestination.response.status, 200);
    assert.equal(
      (
        await request('/reservations/quote', {
          method: 'POST',
          body: {
            vehicleId: fixture.vehicleId,
            startAt: mondayAt(0),
            endAt: mondayAt(1),
            returnBranchId: destinationId,
          },
        })
      ).response.status,
      409,
    );
    const startAt = mondayAt(0);
    const endAt = mondayAt(1);
    const input = { vehicleId: fixture.vehicleId, startAt, endAt };
    const quote = await request('/reservations/quote', { method: 'POST', body: input });
    assert.equal(quote.response.status, 200);
    const booked = await request('/reservations', {
      method: 'POST',
      cookie: fixture.customer,
      body: { ...input, quoteFingerprint: getObject(quote.body).fingerprint },
    });
    assert.equal(booked.response.status, 201);
    const bookingId = getObject(booked.body).id;
    for (const [start, end] of [
      [mondayAt(2, -1), mondayAt(3)],
      [mondayAt(2), mondayAt(3, 4 * 60)],
      [mondayAt(2), mondayAt(3, 10 * 60)],
    ])
      assert.equal(
        (
          await request('/reservations/quote', {
            method: 'POST',
            body: { vehicleId: fixture.vehicleId, startAt: start, endAt: end },
          })
        ).response.status,
        409,
      );
    await assert.rejects(
      dataSource.query('UPDATE reservations SET "startAt" = $1 WHERE id = $2', [
        mondayAt(0, -1),
        bookingId,
      ]),
      (error) => hasConstraint(error, 'reservation_branch_open'),
    );
    const afterHours = {
      vehicleId: fixture.vehicleId,
      startAt: mondayAt(2),
      endAt: mondayAt(2, 12 * 60),
      returnBranchId: destinationId,
    };
    const configureKeyDrop = (afterHoursReturnInstructions: string | null) =>
      request('/branches/Rental%20destination', {
        method: 'PATCH',
        cookie: fixture.admin,
        body: { afterHoursReturnInstructions },
      });
    assert.equal((await configureKeyDrop('   ')).response.status, 400);
    const instructions = 'Park in the marked return area and leave the key in the drop box.';
    const enabled = await configureKeyDrop('  ' + instructions + '  ');
    assert.equal(enabled.response.status, 200);
    assert.equal(getObject(enabled.body).afterHoursReturnInstructions, instructions);
    assert.equal(
      (
        await request('/reservations/quote', {
          method: 'POST',
          body: { ...afterHours, startAt: mondayAt(2, -1) },
        })
      ).response.status,
      409,
    );
    const afterHoursQuote = await request('/reservations/quote', {
      method: 'POST',
      body: afterHours,
    });
    assert.equal(afterHoursQuote.response.status, 200);
    const afterHoursBooking = await request('/reservations', {
      method: 'POST',
      cookie: fixture.customer,
      body: { ...afterHours, quoteFingerprint: getObject(afterHoursQuote.body).fingerprint },
    });
    assert.equal(afterHoursBooking.response.status, 201);
    assert.equal((await configureKeyDrop(null)).response.status, 200);
    await assert.rejects(
      dataSource.query('UPDATE reservations SET "endAt" = $1 WHERE id = $2', [
        mondayAt(2, 13 * 60),
        getObject(afterHoursBooking.body).id,
      ]),
      (error) => hasConstraint(error, 'reservation_branch_open'),
    );
    const reset = await request('/branches/Rental%20start', {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { openingHours: null },
    });
    assert.equal(reset.response.status, 200);
    assert.equal(getObject(reset.body).openingHours, null);
    await dataSource.query(
      'UPDATE reservations SET "startAt" = CURRENT_TIMESTAMP - interval \'1 minute\' WHERE id = $1',
      [fixture.reservationId],
    );
    const closed = await request('/branches/Rental%20start', {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { openingHours: [], afterHoursReturnInstructions: null },
    });
    assert.equal(closed.response.status, 200);
    const pickup = await request(`/reservations/admin/${fixture.reservationId}/pickup`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { documentsVerified: true, odometerKm: 100 },
    });
    assert.equal(pickup.response.status, 409);
    assert.equal(
      (await dataSource.getRepository(Reservation).findOneByOrFail({ id: fixture.reservationId }))
        .pickupAt,
      null,
    );
  });
  it('reads paginated fleet occupancy, full-map filters and customer views from PostgreSQL', async () => {
    const fixture = await createRentalFixture();
    const reservation = await dataSource
      .getRepository(Reservation)
      .findOneByOrFail({ id: fixture.reservationId });
    const params = new URLSearchParams({
      startAt: new Date(reservation.startAt.getTime() - 60000).toISOString(),
      endAt: reservation.endAt.toISOString(),
      query: 'octavia',
      limit: '1',
    });
    const calendar = await request(`/fleet/calendar?${params}`, { cookie: fixture.admin });
    assert.equal(calendar.response.status, 200);
    const calendarBody = getObject(calendar.body);
    assert.equal(getArray(calendar.body).length, 1);
    assert.ok(Array.isArray(calendarBody.events));
    assert.equal(getObject(calendarBody.events[0]).reservationId, fixture.reservationId);
    assert.equal(
      (await request(`/fleet/calendar?${params}`, { cookie: fixture.customer })).response.status,
      403,
    );
    assert.equal(
      (await request(`/fleet/map?query=NEW-0001`, { cookie: fixture.admin })).response.status,
      200,
    );
    const upcoming = await request('/reservations?view=upcoming', { cookie: fixture.customer });
    assert.equal(getArray(upcoming.body).length, 1);
    assert.equal(
      getArray((await request('/reservations?view=history', { cookie: fixture.customer })).body)
        .length,
      0,
    );
    const invalid = await request(
      '/fleet/calendar?startAt=2026-01-01T00:00:00Z&endAt=2027-01-01T00:00:00Z',
      { cookie: fixture.admin },
    );
    assert.equal(invalid.response.status, 400);
    const dashboard = await request('/admin/dashboard', { cookie: fixture.admin });
    assert.equal(dashboard.response.status, 200);
    assert.equal(getObject(dashboard.body).unpaidReservations, 1);
  });

  it('voids mistaken refunds atomically without changing or deleting the original payment', async () => {
    const fixture = await createRentalFixture();
    const pay = await request('/payments/card', {
      method: 'POST',
      cookie: fixture.admin,
      body: { reservationId: fixture.reservationId, amount: 1000 },
    });
    assert.equal(pay.response.status, 201);
    const originalId = String(getObject(pay.body).id);
    const refund = await request(`/payments/${originalId}/refunds`, {
      method: 'POST',
      cookie: fixture.admin,
      body: { amount: 100 },
    });
    assert.equal(refund.response.status, 201);
    const refundId = String(getObject(refund.body).id);
    const path = `/payments/${refundId}/void-refund`;
    assert.equal((await request(path, { method: 'POST' })).response.status, 401);
    assert.equal(
      (await request(path, { method: 'POST', cookie: fixture.customer })).response.status,
      403,
    );
    assert.equal(
      (
        await request(`/payments/${originalId}/void-refund`, {
          method: 'POST',
          cookie: fixture.admin,
        })
      ).response.status,
      409,
    );
    const statement = () =>
      request(`/payments/reservations/${fixture.reservationId}/statement`, {
        cookie: fixture.admin,
      });
    assert.equal(getObject((await statement()).body).remainingAmount, 100);
    assert.ok(app);
    const auditService = app.get(AuditService);
    const record = auditService.record.bind(auditService);
    auditService.record = async () => {
      throw new Error('Audit write failed');
    };
    try {
      assert.equal(
        (await request(path, { method: 'POST', cookie: fixture.admin })).response.status,
        500,
      );
    } finally {
      auditService.record = record;
    }
    assert.equal(getObject((await statement()).body).remainingAmount, 100);
    const results = await Promise.all([
      request(path, { method: 'POST', cookie: fixture.admin }),
      request(path, { method: 'POST', cookie: fixture.admin }),
    ]);
    for (const result of results) {
      assert.equal(result.response.status, 200);
      assert.equal(getObject(result.body).status, 'VOIDED');
      assert.ok(getObject(result.body).voidedAt);
    }
    assert.equal(getObject(results[0]?.body).voidedAt, getObject(results[1]?.body).voidedAt);
    assert.equal(getObject((await statement()).body).remainingAmount, 0);
    const raw: unknown = await dataSource.query('SELECT status,amount FROM payments WHERE id=$1', [
      refundId,
    ]);
    assert.ok(Array.isArray(raw));
    assert.equal(getObject(raw[0]).status, 'PAID');
    assert.equal(Number(getObject(raw[0]).amount), 100);
    assert.equal(
      await dataSource
        .getRepository(AuditLog)
        .countBy({ entityId: refundId, action: 'void_refund' }),
      1,
    );
    await assert.rejects(
      dataSource.query('DELETE FROM payment_voids WHERE "refundPaymentId"=$1', [refundId]),
      (e) => hasConstraint(e, 'refund_void_immutable'),
    );
    const balance = await request(`/payments/${originalId}/refundable`, { cookie: fixture.admin });
    assert.equal(getObject(balance.body).remainingAmount, 1000);
    const dashboard = await request('/admin/dashboard', { cookie: fixture.admin });
    assert.equal(getObject(dashboard.body).unpaidReservations, 0);
    const full = await request(`/payments/${originalId}/refunds`, {
      method: 'POST',
      cookie: fixture.admin,
      body: { amount: 1000 },
    });
    assert.equal(full.response.status, 201);
    assert.equal(getObject((await statement()).body).remainingAmount, 1000);
  });
  it('prevents voiding a refund after its balance has already been repaid', async () => {
    const fixture = await createRentalFixture();
    const pay = (amount: number) =>
      request('/payments/card', {
        method: 'POST',
        cookie: fixture.admin,
        body: { reservationId: fixture.reservationId, amount },
      });
    const original = await pay(1000);
    const originalId = String(getObject(original.body).id);
    const refund = await request(`/payments/${originalId}/refunds`, {
      method: 'POST',
      cookie: fixture.admin,
      body: { amount: 100 },
    });
    const refundId = String(getObject(refund.body).id);
    assert.equal((await pay(100)).response.status, 201);
    const result = await request(`/payments/${refundId}/void-refund`, {
      method: 'POST',
      cookie: fixture.admin,
    });
    assert.equal(result.response.status, 409);
    assert.equal(getObject(result.body).code, 'REFUND_VOID_EXCEEDS_TOTAL');
    const admin = await dataSource
      .getRepository(User)
      .findOneByOrFail({ email: 'rental-admin@example.com' });
    await assert.rejects(
      dataSource.query(
        'INSERT INTO payment_voids ("refundPaymentId","recordedBy") VALUES ($1,$2)',
        [refundId, admin.id],
      ),
      (e) => hasConstraint(e, 'refund_void_total'),
    );
    assert.equal(
      (
        await request(`/payments/${refundId}/status`, {
          method: 'PATCH',
          cookie: fixture.admin,
          body: { status: 'VOIDED' },
        })
      ).response.status,
      400,
    );
  });

  it('rolls back a card payment whose audit record fails and computes refund balances on the server', async () => {
    const fixture = await createRentalFixture();
    assert.ok(app);
    const repository = app.get(PaymentsRepository);
    const auditService = app.get(AuditService);
    const record = auditService.record.bind(auditService);
    auditService.record = async () => {
      throw new Error('Audit write failed');
    };
    const payByCard = (cookie: string, amount: number) =>
      request('/payments/card', {
        method: 'POST',
        cookie,
        body: { reservationId: fixture.reservationId, amount },
      });
    try {
      const failed = await payByCard(fixture.admin, 1000);
      assert.equal(failed.response.status, 500);
      assert.equal(await repository.count(fixture.reservationId), 0);
    } finally {
      auditService.record = record;
    }
    const partial = await payByCard(fixture.customer, 400);
    assert.equal(partial.response.status, 409);
    assert.equal(getObject(partial.body).code, 'PAYMENT_AMOUNT_CHANGED');
    const stranger = await register('card-stranger@example.com', 'Card Stranger');
    assert.equal((await payByCard(stranger, 1000)).response.status, 404);
    const paid = await payByCard(fixture.customer, 1000);
    assert.equal(paid.response.status, 201);
    const id = getObject(paid.body).id;
    assert.equal(typeof id, 'string');
    assert.equal(getObject(paid.body).status, 'PAID');
    const refunded = await request(`/payments/${String(id)}/refunds`, {
      method: 'POST',
      cookie: fixture.admin,
      body: { amount: 250 },
    });
    assert.equal(refunded.response.status, 201);
    const balance = await request(`/payments/${String(id)}/refundable`, { cookie: fixture.admin });
    assert.equal(getObject(balance.body).remainingAmount, 750);
    assert.equal(
      (await request(`/payments/${String(id)}/refundable`, { cookie: fixture.customer })).response
        .status,
      403,
    );
    const statement = await request(`/payments/reservations/${fixture.reservationId}/statement`, {
      cookie: fixture.customer,
    });
    assert.equal(getObject(statement.body).totalPaid, 1000);
    assert.equal(getObject(statement.body).totalRefunded, 250);
    assert.equal(getObject(statement.body).paymentStatus, 'PARTIALLY_PAID');
    const audit = await request('/admin/audit?action=record_payment', { cookie: fixture.admin });
    const entries = getObject(audit.body).items;
    assert.ok(Array.isArray(entries));
    assert.equal(entries.length, 1);
    assert.equal(getObject(entries[0]).actorName, 'Rental Customer');
  });

  it('lets the rental office book, reschedule and cancel on behalf of a customer', async () => {
    const fixture = await createRentalFixture();
    const directory = await request('/admin/customers?query=rental-customer', {
      cookie: fixture.admin,
    });
    assert.equal(directory.response.status, 200);
    const [listed] = getArray(directory.body);
    const customer = getObject(listed);
    assert.equal(customer.email, 'rental-customer@example.com');
    assert.equal(customer.reservationCount, 1);
    assert.equal(customer.unpaidCount, 1);
    assert.equal(customer.isProfileComplete, true);
    const customerUserId = String(customer.userId);
    assert.equal(
      (await request('/admin/customers', { cookie: fixture.customer })).response.status,
      403,
    );

    const start = Date.now() + 3 * 86_400_000;
    const period = {
      vehicleId: fixture.vehicleId,
      startAt: new Date(start).toISOString(),
      endAt: new Date(start + 2 * 86_400_000).toISOString(),
    };
    const quote = await request('/reservations/quote', { method: 'POST', body: period });
    assert.equal(quote.response.status, 200);
    const booking = { ...period, quoteFingerprint: getObject(quote.body).fingerprint };
    assert.equal(
      (
        await request('/reservations/admin', {
          method: 'POST',
          cookie: fixture.customer,
          body: { ...booking, customerUserId },
        })
      ).response.status,
      403,
    );
    const created = await request('/reservations/admin', {
      method: 'POST',
      cookie: fixture.admin,
      body: { ...booking, customerUserId },
    });
    assert.equal(created.response.status, 201);
    const reservation = getObject(created.body);
    const reservationId = String(reservation.id);
    assert.equal(reservation.customerEmail, 'rental-customer@example.com');
    assert.equal(reservation.totalPrice, 2000);
    assert.equal(getObject(reservation.balance).paymentStatus, 'UNPAID');
    assert.equal(
      (await request(`/reservations/${reservationId}`, { cookie: fixture.customer })).response
        .status,
      200,
    );
    const audit = await dataSource
      .getRepository(AuditLog)
      .findOneByOrFail({ entityId: reservationId, action: 'create_reservation' });
    const admin = await dataSource
      .getRepository(User)
      .findOneByOrFail({ email: 'rental-admin@example.com' });
    assert.equal(audit.actorUserId, admin.id);

    const cash = await request('/payments', {
      method: 'POST',
      cookie: fixture.admin,
      body: { reservationId, method: 'CASH', amount: 2000 },
    });
    assert.equal(cash.response.status, 201);

    const shorter = { startAt: period.startAt, endAt: new Date(start + 86_400_000).toISOString() };
    const changeQuote = await request(`/reservations/admin/${reservationId}/change-quote`, {
      method: 'POST',
      cookie: fixture.admin,
      body: shorter,
    });
    assert.equal(changeQuote.response.status, 200);
    const changed = await request(`/reservations/admin/${reservationId}/change`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: {
        ...shorter,
        quoteFingerprint: getObject(changeQuote.body).fingerprint,
        quotedTotalPriceCents: getObject(changeQuote.body).totalPriceCents,
        quotedCurrency: 'CZK',
      },
    });
    assert.equal(changed.response.status, 200);
    const changedReservation = getObject(changed.body);
    assert.equal(changedReservation.totalPrice, 1000);
    assert.equal(changedReservation.bookedTotalPrice, 2000);
    assert.equal(getObject(changedReservation.balance).paymentStatus, 'OVERPAID');
    assert.equal(getObject(changedReservation.balance).overpaidAmount, 1000);
    await assert.rejects(
      dataSource.query('UPDATE reservations SET "bookedTotalPrice" = 1 WHERE id = $1', [
        reservationId,
      ]),
      (error) => hasConstraint(error, 'reservation_terms_immutable'),
    );

    const unpaid = await request('/reservations/admin?view=UNPAID', { cookie: fixture.admin });
    assert.deepEqual(
      getArray(unpaid.body).map((item) => getObject(item).id),
      [fixture.reservationId],
    );
    const forCustomer = await request(
      `/reservations/admin?customerUserId=${customerUserId}&order=ASC`,
      { cookie: fixture.admin },
    );
    assert.equal(getArray(forCustomer.body).length, 2);

    const cancelled = await request(`/reservations/admin/${reservationId}/cancel`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { reason: 'Customer called the branch' },
    });
    assert.equal(cancelled.response.status, 200);
    assert.equal(getObject(cancelled.body).status, 'CANCELLED');
    const statement = await request(`/payments/reservations/${reservationId}/statement`, {
      cookie: fixture.customer,
    });
    assert.equal(getObject(statement.body).amountDue, 0);
    assert.equal(getObject(statement.body).overpaidAmount, 2000);
    assert.equal(getObject(statement.body).canCollectPayment, false);
  });

  it('supports walk-in offline customers without login, phone search, admin profile completion and pickup readiness', async () => {
    const fixture = await createRentalFixture();
    const createdCustomer = await request('/admin/customers', {
      method: 'POST',
      cookie: fixture.admin,
      body: {
        fullName: 'Walk-in Driver',
        email: 'WalkIn.Driver@example.com',
        phone: '+420 777 888 999',
      },
    });
    assert.equal(createdCustomer.response.status, 201);
    const offlineUserId = getObject(createdCustomer.body).userId;
    assert.ok(typeof offlineUserId === 'string');
    assert.equal(getObject(createdCustomer.body).accountStatus, 'PENDING');
    assert.equal(getObject(createdCustomer.body).phone, '+420 777 888 999');

    // Offline customer cannot log in and public registration cannot take over the email.
    const loginAttempt = await request('/auth/login', {
      method: 'POST',
      body: { email: 'walkin.driver@example.com', password: 'some-password' },
    });
    assert.equal(loginAttempt.response.status, 401);
    const registerAttempt = await request('/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Hijacker',
        email: 'walkin.driver@example.com',
        password: 'long-enough-password',
      },
    });
    assert.equal(registerAttempt.response.status, 409);

    // Phone search finds the offline customer.
    const foundByPhone = await request('/admin/customers?query=888999', { cookie: fixture.admin });
    assert.equal(foundByPhone.response.status, 200);
    assert.equal(getArray(foundByPhone.body).length, 1);
    assert.equal(getObject(getArray(foundByPhone.body)[0]).userId, offlineUserId);

    // Book a future slot for the offline customer, then verify pickup readiness & admin profile edit.
    const startAt = new Date(Date.now() + 7 * 86400000).toISOString();
    const endAt = new Date(Date.now() + 9 * 86400000).toISOString();
    const quote = await request('/reservations/quote', {
      method: 'POST',
      body: { vehicleId: fixture.vehicleId, startAt, endAt },
    });
    assert.equal(quote.response.status, 200);
    const booking = await request('/reservations/admin', {
      method: 'POST',
      cookie: fixture.admin,
      body: {
        customerUserId: offlineUserId,
        vehicleId: fixture.vehicleId,
        startAt,
        endAt,
        quoteFingerprint: getObject(quote.body).fingerprint,
      },
    });
    assert.equal(booking.response.status, 201);
    const bookingId = getObject(booking.body).id;
    assert.ok(typeof bookingId === 'string');

    // Cancel the initial fixture booking so the vehicle is free for immediate pickup check.
    const cancelledFixture = await request(`/reservations/admin/${fixture.reservationId}/cancel`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { reason: 'Free vehicle for offline customer test' },
    });
    assert.equal(cancelledFixture.response.status, 200);

    // Move start into pickup window to verify server readiness blocks until driver profile is complete.
    await dataSource.query('UPDATE reservations SET "startAt" = $1 WHERE id = $2', [
      new Date(Date.now() - 60000),
      bookingId,
    ]);
    const readinessBefore = await request(`/reservations/admin/${bookingId}/pickup-readiness`, {
      cookie: fixture.admin,
    });
    assert.equal(readinessBefore.response.status, 200);
    assert.equal(getObject(readinessBefore.body).canPickup, false);

    // Admin completes driver profile; readiness becomes true.
    const updatedProfile = await request(`/customers/${offlineUserId}`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: {
        dateOfBirth: '1992-03-15',
        driverLicenseNumber: 'OF123456',
        driverLicenseValidUntil: '2032-12-31',
        driverLicenseCategories: ['B'],
      },
    });
    assert.equal(updatedProfile.response.status, 200);

    const readinessAfter = await request(`/reservations/admin/${bookingId}/pickup-readiness`, {
      cookie: fixture.admin,
    });
    assert.equal(readinessAfter.response.status, 200);
    assert.equal(getObject(readinessAfter.body).canPickup, true);
  });

  it('allows an administrator to act as a customer while preserving role separation and licence checks', async () => {
    const fixture = await createRentalFixture();

    // Create a second administrator account to test admin-books-for-other-admin as well.
    const secondAdminReg = await request('/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Second Admin',
        email: 'second-admin@example.com',
        password: 'password1234',
      },
    });
    assert.equal(secondAdminReg.response.status, 201);
    await dataSource
      .getRepository(User)
      .update({ email: 'second-admin@example.com' }, { role: UserRole.ADMIN });
    const secondAdminId = getObject(secondAdminReg.body).id;
    assert.ok(typeof secondAdminId === 'string');

    // Admin appears in customer directory with role ADMIN.
    const directory = await request('/admin/customers?query=rental-admin', {
      cookie: fixture.admin,
    });
    assert.equal(directory.response.status, 200);
    const adminEntry = getObject(getArray(directory.body)[0]);
    const adminUserId = adminEntry.userId;
    assert.ok(typeof adminUserId === 'string');
    assert.equal(adminEntry.role, UserRole.ADMIN);

    const detail = await request(`/admin/customers/${adminUserId}`, { cookie: fixture.admin });
    assert.equal(detail.response.status, 200);
    assert.equal(getObject(detail.body).role, UserRole.ADMIN);

    // Admin views and updates own driver profile via /customers/me.
    const initialProfile = await request('/customers/me', { cookie: fixture.admin });
    assert.equal(initialProfile.response.status, 200);

    const updatedWithoutB = await request('/customers/me', {
      method: 'PATCH',
      cookie: fixture.admin,
      body: {
        phone: '+420 777 444 555',
        dateOfBirth: '1988-05-20',
        driverLicenseNumber: 'AD001122',
        driverLicenseValidUntil: '2032-12-31',
        driverLicenseCategories: ['A'],
      },
    });
    assert.equal(updatedWithoutB.response.status, 200);

    const readinessNoB = await request('/customers/me/driver-readiness', {
      cookie: fixture.admin,
    });
    assert.equal(readinessNoB.response.status, 200);
    assert.equal(getObject(readinessNoB.body).isReady, false);

    // Admin creates a reservation for themselves via customer endpoint POST /reservations.
    const startAt = new Date(Date.now() + 14 * 86400000).toISOString();
    const endAt = new Date(Date.now() + 16 * 86400000).toISOString();
    const selfQuote = await request('/reservations/quote', {
      method: 'POST',
      body: { vehicleId: fixture.vehicleId, startAt, endAt },
    });
    assert.equal(selfQuote.response.status, 200);
    const selfBooking = await request('/reservations', {
      method: 'POST',
      cookie: fixture.admin,
      body: {
        vehicleId: fixture.vehicleId,
        startAt,
        endAt,
        quoteFingerprint: getObject(selfQuote.body).fingerprint,
      },
    });
    assert.equal(selfBooking.response.status, 201);
    const selfBookingId = getObject(selfBooking.body).id;
    assert.ok(typeof selfBookingId === 'string');

    // Admin can view own reservation via /reservations/:id, but NOT a customer's reservation via /reservations/:id.
    assert.equal(
      (await request(`/reservations/${selfBookingId}`, { cookie: fixture.admin })).response.status,
      200,
    );
    assert.equal(
      (await request(`/reservations/${fixture.reservationId}`, { cookie: fixture.admin })).response
        .status,
      404,
    );

    // Admin can pay their own reservation via card gateway, change dates, and cancel it.
    const selfStatement = await request(`/payments/reservations/${selfBookingId}/statement`, {
      cookie: fixture.admin,
    });
    assert.equal(selfStatement.response.status, 200);
    const remaining = getObject(selfStatement.body).remainingAmount;
    const paid = await request('/payments/card', {
      method: 'POST',
      cookie: fixture.admin,
      body: { reservationId: selfBookingId, amount: remaining },
    });
    assert.equal(paid.response.status, 201);

    const newEndAt = new Date(Date.now() + 17 * 86400000).toISOString();
    const changeQuote = await request(`/reservations/${selfBookingId}/change-quote`, {
      method: 'POST',
      cookie: fixture.admin,
      body: { startAt, endAt: newEndAt },
    });
    assert.equal(changeQuote.response.status, 200);
    const changed = await request(`/reservations/${selfBookingId}/change`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: {
        startAt,
        endAt: newEndAt,
        quoteFingerprint: getObject(changeQuote.body).fingerprint,
        quotedTotalPriceCents: getObject(changeQuote.body).totalPriceCents,
        quotedCurrency: getObject(changeQuote.body).currency,
      },
    });
    assert.equal(changed.response.status, 200);

    // Move start into pickup window and verify pickup is REJECTED without category B licence!
    await request(`/reservations/admin/${fixture.reservationId}/cancel`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { reason: 'Free vehicle for admin pickup test' },
    });
    await dataSource.query('UPDATE reservations SET "startAt" = $1 WHERE id = $2', [
      new Date(Date.now() - 60000),
      selfBookingId,
    ]);
    const pickupWithoutB = await request(`/reservations/admin/${selfBookingId}/pickup`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { odometerKm: 12000, documentsVerified: true },
    });
    assert.equal(pickupWithoutB.response.status, 409);

    // Restore future start so admin can cancel via customer endpoint.
    await dataSource.query('UPDATE reservations SET "startAt" = $1 WHERE id = $2', [
      new Date(Date.now() + 14 * 86400000),
      selfBookingId,
    ]);
    const cancelledSelf = await request(`/reservations/${selfBookingId}/cancel`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { reason: 'Admin cancelled own booking' },
    });
    assert.equal(cancelledSelf.response.status, 200);

    // Admin creates a reservation for another admin via /reservations/admin.
    const otherQuote = await request('/reservations/quote', {
      method: 'POST',
      body: { vehicleId: fixture.vehicleId, startAt, endAt },
    });
    const otherBooking = await request('/reservations/admin', {
      method: 'POST',
      cookie: fixture.admin,
      body: {
        customerUserId: secondAdminId,
        vehicleId: fixture.vehicleId,
        startAt,
        endAt,
        quoteFingerprint: getObject(otherQuote.body).fingerprint,
      },
    });
    assert.equal(otherBooking.response.status, 201);

    // Regular customer is still rejected from admin endpoints.
    assert.equal(
      (await request('/admin/customers', { cookie: fixture.customer })).response.status,
      403,
    );
  });

  it('keeps one customer hand-over report per stage beside the staff record', async () => {
    const fixture = await createRentalFixture();
    const path = `/reservations/${fixture.reservationId}/handover-reports`;
    const report = {
      stage: 'PICKUP',
      odometerKm: 105,
      fuelPercent: 90,
      checklist: ['INTERIOR_CLEAN', 'LIGHTS_AND_TYRES_OK', 'KEYS_AND_DOCUMENTS'],
      conditionNotes: '  Scratch on the left rear door  ',
    };
    const send = (body: unknown, cookie = fixture.customer) =>
      request(path, { method: 'POST', cookie, body });

    const beforePickup = await send(report);
    assert.equal(beforePickup.response.status, 409);
    assert.equal(getObject(beforePickup.body).code, 'HANDOVER_REPORT_REQUIRES_PICKUP');
    assert.deepEqual(
      getObject((await request(path, { cookie: fixture.customer })).body).openStages,
      [],
    );

    await dataSource.query('UPDATE reservations SET "startAt" = $1 WHERE id = $2', [
      new Date(Date.now() - 1000),
      fixture.reservationId,
    ]);
    const pickup = await request(`/reservations/admin/${fixture.reservationId}/pickup`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { documentsVerified: true, odometerKm: 100 },
    });
    assert.equal(pickup.response.status, 200);

    const undescribed = await send({ ...report, conditionNotes: undefined });
    assert.equal(undescribed.response.status, 400);
    assert.equal(getObject(undescribed.body).code, 'HANDOVER_REPORT_NOTES_REQUIRED');
    assert.equal((await send({ ...report, checklist: ['UNKNOWN'] })).response.status, 400);

    const other = await register('other-reporter@example.com', 'Other Reporter');
    assert.equal((await send(report, other)).response.status, 404);
    assert.equal((await request(path, { cookie: other })).response.status, 404);

    const [first, second] = await Promise.all([send(report), send(report)]);
    assert.deepEqual([first.response.status, second.response.status].sort(), [201, 409]);
    const created = getObject((first.response.status === 201 ? first : second).body);
    assert.equal(created.conditionNotes, 'Scratch on the left rear door');
    assert.equal(created.odometerKm, 105);

    const mine = getObject((await request(path, { cookie: fixture.customer })).body);
    assert.equal((mine.reports as unknown[]).length, 1);
    assert.deepEqual(mine.openStages, ['RETURN']);

    const returned = await send({ stage: 'RETURN', odometerKm: 480, checklist: [] });
    assert.equal(returned.response.status, 400);
    const returnReport = await send({
      stage: 'RETURN',
      odometerKm: 480,
      checklist: ['EXTERIOR_WITHOUT_DAMAGE', 'INTERIOR_CLEAN', 'LIGHTS_AND_TYRES_OK'],
      conditionNotes: 'Second key left in the glove box',
    });
    assert.equal(returnReport.response.status, 201);

    // The report is evidence only: the rental stays open and the fleet reading is untouched.
    const reservation = await dataSource
      .getRepository(Reservation)
      .findOneByOrFail({ id: fixture.reservationId });
    assert.equal(reservation.status, 'CONFIRMED');
    assert.equal(reservation.returnAt, null);
    const vehicle = await dataSource.getRepository(Vehicle).findOneByOrFail({
      id: fixture.vehicleId,
    });
    assert.equal(vehicle.odometerKm, 100);

    const staffView = await request(
      `/reservations/admin/${fixture.reservationId}/handover-reports`,
      { cookie: fixture.admin },
    );
    assert.equal(staffView.response.status, 200);
    assert.deepEqual(
      (getObject(staffView.body).reports as { stage: string }[]).map((entry) => entry.stage),
      ['PICKUP', 'RETURN'],
    );
    assert.equal(
      (
        await request(`/reservations/admin/${fixture.reservationId}/handover-reports`, {
          cookie: fixture.customer,
        })
      ).response.status,
      403,
    );
    assert.equal(
      await dataSource
        .getRepository(AuditLog)
        .countBy({ action: 'submit_handover_report', entityId: fixture.reservationId }),
      2,
    );
  });
});
