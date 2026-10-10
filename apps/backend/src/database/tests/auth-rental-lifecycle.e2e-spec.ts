import assert from 'node:assert/strict';
import { Server } from 'node:http';
import { after, before, beforeEach, describe, it } from 'node:test';

import { ValidationPipe } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { QueryFailedError } from 'typeorm';

import { AppModule } from '../../app.module';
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

  beforeEach(async () => {
    await cleanDatabase();
  });

  after(async () => {
    if (app !== undefined) await app.close();
    if (dataSource.isInitialized) {
      await cleanDatabase();
      await dataSource.destroy();
    }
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

    // Move the reservation start into the past to exercise its pickup lifecycle.
    await dataSource.query('UPDATE reservations SET "startAt" = $1 WHERE id = $2', [
      new Date(Date.now() - 1_000),
      reservationId,
    ]);

    const pickup = await request(`/reservations/admin/${reservationId}/pickup`, {
      method: 'PATCH',
      cookie: adminCookie,
      body: { odometerKm: 100 },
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
  it('protects customer profiles and invalidates verification after a license change', async () => {
    const customer = await register('profile@example.com', 'Profile Customer');
    const admin = await register('profile-admin@example.com', 'Profile Admin');
    await dataSource
      .getRepository(User)
      .update({ email: 'profile-admin@example.com' }, { role: UserRole.ADMIN });
    const user = await dataSource
      .getRepository(User)
      .findOneByOrFail({ email: 'profile@example.com' });
    const update = await request('/customers/me', {
      method: 'PATCH',
      cookie: customer,
      body: { phone: '+420 777 123 456', driverLicenseNumber: 'ab123456' },
    });
    assert.equal(update.response.status, 200);
    assert.equal(getObject(update.body).driverLicenseNumber, 'AB123456');
    const forbidden = await request(`/customers/${user.id}/driver-license-verification`, {
      method: 'PATCH',
      cookie: customer,
      body: { verified: true },
    });
    assert.equal(forbidden.response.status, 403);
    const verified = await request(`/customers/${user.id}/driver-license-verification`, {
      method: 'PATCH',
      cookie: admin,
      body: { verified: true },
    });
    assert.equal(verified.response.status, 200);
    assert.equal(typeof getObject(verified.body).driverLicenseVerifiedAt, 'string');
    await dataSource
      .getRepository(User)
      .update({ email: 'profile-admin@example.com' }, { isActive: false });
    const unchanged = await request('/customers/me', {
      method: 'PATCH',
      cookie: customer,
      body: { phone: '+420 888 123 456' },
    });
    assert.equal(typeof getObject(unchanged.body).driverLicenseVerifiedAt, 'string');
    const changed = await request('/customers/me', {
      method: 'PATCH',
      cookie: customer,
      body: { driverLicenseNumber: 'CD123456' },
    });
    assert.equal(changed.response.status, 200);
    assert.equal(getObject(changed.body).driverLicenseVerifiedAt, null);
    assert.equal(getObject(changed.body).driverLicenseVerifiedBy, null);
    const blank = await request('/customers/me', {
      method: 'PATCH',
      cookie: customer,
      body: { driverLicenseNumber: '     ' },
    });
    assert.equal(blank.response.status, 400);
  });

  it('records rental payments and deposits with ownership and concurrent refund limits', async () => {
    const fixture = await createRentalFixture();
    const payment = await request('/payments', {
      method: 'POST',
      cookie: fixture.admin,
      body: {
        reservationId: fixture.reservationId,
        kind: 'RENTAL',
        method: 'SIMULATED',
        amount: 300,
      },
    });
    assert.equal(payment.response.status, 201);
    const id = getObject(payment.body).id;
    assert.ok(typeof id === 'string');
    assert.equal(getObject(payment.body).currency, 'CZK');
    const unprocessed = await request(`/payments/${id}/refunds`, {
      method: 'POST',
      cookie: fixture.admin,
      body: { amount: 1 },
    });
    assert.equal(unprocessed.response.status, 409);
    const paid = await request(`/payments/${id}/status`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { status: 'PAID' },
    });
    assert.equal(paid.response.status, 200);
    await assert.rejects(dataSource.query('DELETE FROM payments WHERE id = $1', [id]), (error) =>
      hasConstraint(error, 'payment_immutable'),
    );
    const recorder = await dataSource
      .getRepository(User)
      .findOneByOrFail({ email: 'rental-admin@example.com' });
    await assert.rejects(
      dataSource.query(
        `INSERT INTO payments ("reservationId", kind, status, method, amount, currency, "recordedBy")
      VALUES ($1, 'DEPOSIT', 'PENDING', 'SIMULATED', 'NaN', 'CZK', $2)`,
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
    const deposit = await request('/payments', {
      method: 'POST',
      cookie: fixture.admin,
      body: { reservationId: fixture.reservationId, kind: 'DEPOSIT', method: 'CASH', amount: 5000 },
    });
    assert.equal(deposit.response.status, 201);
    const overpayment = await request('/payments', {
      method: 'POST',
      cookie: fixture.admin,
      body: {
        reservationId: fixture.reservationId,
        kind: 'RENTAL',
        method: 'BANK_TRANSFER',
        amount: 1000.01,
      },
    });
    assert.equal(overpayment.response.status, 201);
    const excessiveId = getObject(overpayment.body).id;
    assert.ok(typeof excessiveId === 'string');
    assert.equal(
      (
        await request(`/payments/${excessiveId}/status`, {
          method: 'PATCH',
          cookie: fixture.admin,
          body: { status: 'PAID' },
        })
      ).response.status,
      409,
    );
    assert.equal(
      (
        await request(`/payments/reservations/${fixture.reservationId}`, {
          cookie: fixture.customer,
        })
      ).response.status,
      200,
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
          body: { reservationId: fixture.reservationId, kind: 'RENTAL', method: 'CASH', amount: 1 },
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
      body: { odometerKm: 100, fuelPercent: 80, conditionNotes: 'Scratch on rear bumper' },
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
});
