import { ReservationsService } from '../../modules/reservations/services/reservations.service';
import { AuditSource } from '../../modules/audit/entities/audit-log.entity';
import { Reservation } from '../../modules/reservations/entities/reservation.entity';
import { VehicleBlock } from '../../modules/reservations/entities/vehicle-block.entity';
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

async function verifyRentalLicense(customer: string, admin: string): Promise<void> {
  const account = getObject((await request('/auth/me', { cookie: customer })).body);
  const updated = await request('/customers/me', {
    method: 'PATCH',
    cookie: customer,
    body: {
      driverLicenseNumber: 'AB123456',
      driverLicenseValidUntil: '2030-12-31',
      driverLicenseCategories: ['B'],
    },
  });
  assert.equal(updated.response.status, 200);
  const verified = await request(`/customers/${String(account.id)}/driver-license-verification`, {
    method: 'PATCH',
    cookie: admin,
    body: { verified: true },
  });
  assert.equal(verified.response.status, 200);
}

async function createRentalFixture(
  oneWay = false,
  rentalRules: {
    includedKmPerDay?: number | null;
    extraKmRate?: number;
    lateReturnHourlyRate?: number;
  } = {},
): Promise<{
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
  await verifyRentalLicense(customer, admin);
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
      depositAmount: 5000,
      ...rentalRules,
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

    await verifyRentalLicense(customerCookie, adminCookie);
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
      body: {
        phone: '+420 777 123 456',
        driverLicenseNumber: 'ab123456',
        driverLicenseValidUntil: '2030-12-31',
        driverLicenseCategories: ['B'],
      },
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
  it('snapshots agreed deposits and prevents stale approval and concurrent overcollection', async () => {
    const fixture = await createRentalFixture();
    const booking = await request(`/reservations/${fixture.reservationId}`, {
      cookie: fixture.customer,
    });
    assert.equal(getObject(booking.body).depositAmountSnapshot, 5000);
    assert.equal(
      (
        await request(`/fleet/${fixture.vehicleId}`, {
          method: 'PATCH',
          cookie: fixture.admin,
          body: { depositAmount: 7000 },
        })
      ).response.status,
      200,
    );
    assert.equal(
      getObject(
        (await request(`/reservations/${fixture.reservationId}`, { cookie: fixture.customer }))
          .body,
      ).depositAmountSnapshot,
      5000,
    );
    const start = Date.now() + 2 * 86400000;
    const period = {
      vehicleId: fixture.vehicleId,
      startAt: new Date(start).toISOString(),
      endAt: new Date(start + 86400000).toISOString(),
    };
    const quote = await request('/reservations/quote', { method: 'POST', body: period });
    assert.equal(quote.response.status, 200);
    assert.equal(getObject(quote.body).depositAmount, 7000);
    await request(`/fleet/${fixture.vehicleId}`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { depositAmount: 8000 },
    });
    const stale = await request('/reservations', {
      method: 'POST',
      cookie: fixture.customer,
      body: { ...period, quoteFingerprint: getObject(quote.body).fingerprint },
    });
    assert.equal(stale.response.status, 409);
    const candidates = await Promise.all(
      [1, 2].map(() =>
        request('/payments', {
          method: 'POST',
          cookie: fixture.admin,
          body: {
            reservationId: fixture.reservationId,
            kind: 'DEPOSIT',
            method: 'SIMULATED',
            amount: 3000,
          },
        }),
      ),
    );
    const paid = await Promise.all(
      candidates.map((candidate) => {
        assert.equal(candidate.response.status, 201);
        const id = getObject(candidate.body).id;
        assert.ok(typeof id === 'string');
        return request(`/payments/${id}/status`, {
          method: 'PATCH',
          cookie: fixture.admin,
          body: { status: 'PAID' },
        });
      }),
    );
    assert.deepEqual(paid.map((result) => result.response.status).sort(), [200, 409]);
    const statement = await request(`/payments/reservations/${fixture.reservationId}/statement`, {
      cookie: fixture.customer,
    });
    assert.equal(statement.response.status, 200);
    assert.equal(getObject(statement.body).depositAmount, 5000);
    assert.equal(getObject(statement.body).depositHeld, 3000);
    assert.equal(getObject(statement.body).depositRemaining, 2000);
    assert.equal(getObject(statement.body).rentalPaid, 0);
    await assert.rejects(
      dataSource.query('UPDATE reservations SET "depositAmountSnapshot" = 6000 WHERE id = $1', [
        fixture.reservationId,
      ]),
      (error) => hasConstraint(error, 'deposit_snapshot_immutable'),
    );
  });

  it('bills additional charges and requires a refund before voiding a paid charge', async () => {
    const fixture = await createRentalFixture();
    for (const input of [
      { kind: 'FUEL', amount: 100, description: 'Missing fuel' },
      { kind: 'DAMAGE', amount: 250, description: 'Bumper repair' },
    ]) {
      assert.equal(
        (
          await request(`/reservations/admin/${fixture.reservationId}/charges`, {
            method: 'POST',
            cookie: fixture.admin,
            body: input,
          })
        ).response.status,
        201,
      );
    }
    const charges = await request(`/reservations/${fixture.reservationId}/charges`, {
      cookie: fixture.customer,
    });
    assert.equal(charges.response.status, 200);
    assert.ok(Array.isArray(charges.body));
    const damage = charges.body.map(getObject).find((charge) => charge.kind === 'DAMAGE');
    assert.ok(damage);
    assert.ok(typeof damage.id === 'string');
    const other = await register('billing-other@example.com', 'Other Customer');
    assert.equal(
      (await request(`/reservations/${fixture.reservationId}/charges`, { cookie: other })).response
        .status,
      404,
    );
    assert.equal(
      (
        await request(`/payments/reservations/${fixture.reservationId}/statement`, {
          cookie: other,
        })
      ).response.status,
      404,
    );
    assert.equal(
      (
        await request(`/reservations/admin/${fixture.reservationId}/charges`, {
          method: 'POST',
          cookie: fixture.customer,
          body: { kind: 'FUEL', amount: 1, description: 'Forged charge' },
        })
      ).response.status,
      403,
    );
    const payment = await request('/payments', {
      method: 'POST',
      cookie: fixture.admin,
      body: { reservationId: fixture.reservationId, kind: 'RENTAL', method: 'CASH', amount: 1350 },
    });
    assert.equal(payment.response.status, 201);
    const paymentId = getObject(payment.body).id;
    assert.ok(typeof paymentId === 'string');
    assert.equal(
      (
        await request(`/payments/${paymentId}/status`, {
          method: 'PATCH',
          cookie: fixture.admin,
          body: { status: 'PAID' },
        })
      ).response.status,
      200,
    );
    const path = `/reservations/admin/${fixture.reservationId}/charges/${damage.id}/void`;
    assert.equal(
      (await request(path, { method: 'PATCH', cookie: fixture.admin })).response.status,
      409,
    );
    assert.equal(
      (
        await request(`/payments/${paymentId}/refunds`, {
          method: 'POST',
          cookie: fixture.admin,
          body: { amount: 250 },
        })
      ).response.status,
      201,
    );
    const voided = await request(path, { method: 'PATCH', cookie: fixture.admin });
    assert.equal(voided.response.status, 200);
    assert.equal(typeof getObject(voided.body).voidedAt, 'string');
    const statement = getObject(
      (
        await request(`/payments/reservations/${fixture.reservationId}/statement`, {
          cookie: fixture.customer,
        })
      ).body,
    );
    assert.equal(statement.baseRent, 1000);
    assert.equal(statement.chargesTotal, 100);
    assert.equal(statement.totalDue, 1100);
    assert.equal(statement.rentalPaid, 1100);
    assert.equal(statement.rentalRemaining, 0);
    await assert.rejects(
      dataSource.query('DELETE FROM reservation_charges WHERE id = $1', [damage.id]),
      (error) => hasConstraint(error, 'charge_immutable'),
    );
  });

  it('validates license expiry and categories and resets verification when either changes', async () => {
    const fixture = await createRentalFixture();
    const user = await dataSource
      .getRepository(User)
      .findOneByOrFail({ email: 'rental-customer@example.com' });
    const update = await request('/customers/me', {
      method: 'PATCH',
      cookie: fixture.customer,
      body: {
        driverLicenseNumber: 'AB123456',
        driverLicenseValidUntil: '2030-12-31',
        driverLicenseCategories: ['B', 'BE'],
      },
    });
    assert.equal(update.response.status, 200);
    assert.deepEqual(getObject(update.body).driverLicenseCategories, ['B', 'BE']);
    const verify = () =>
      request(`/customers/${user.id}/driver-license-verification`, {
        method: 'PATCH',
        cookie: fixture.admin,
        body: { verified: true },
      });
    assert.equal((await verify()).response.status, 200);
    const changed = await request('/customers/me', {
      method: 'PATCH',
      cookie: fixture.customer,
      body: { driverLicenseCategories: ['B'] },
    });
    assert.equal(getObject(changed.body).driverLicenseVerifiedAt, null);
    assert.equal((await verify()).response.status, 200);
    const expired = await request('/customers/me', {
      method: 'PATCH',
      cookie: fixture.customer,
      body: { driverLicenseValidUntil: '2020-01-01' },
    });
    assert.equal(getObject(expired.body).driverLicenseVerifiedAt, null);
    assert.equal((await verify()).response.status, 409);
    for (const body of [
      { driverLicenseCategories: ['X'] },
      { driverLicenseCategories: ['B', 'B'] },
      { driverLicenseValidUntil: '2030-02-30' },
      { driverLicenseCategories: null },
    ]) {
      assert.equal(
        (await request('/customers/me', { method: 'PATCH', cookie: fixture.customer, body }))
          .response.status,
        400,
      );
    }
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
  it('blocks pickup without verification or category B and leaves vehicle and reservation untouched', async () => {
    const fixture = await createRentalFixture();
    const user = await dataSource
      .getRepository(User)
      .findOneByOrFail({ email: 'rental-customer@example.com' });
    await dataSource.query('UPDATE reservations SET "startAt" = $1 WHERE id = $2', [
      new Date(Date.now() - 1000),
      fixture.reservationId,
    ]);
    const pickup = () =>
      request(`/reservations/admin/${fixture.reservationId}/pickup`, {
        method: 'PATCH',
        cookie: fixture.admin,
        body: { odometerKm: 100 },
      });
    await request(`/customers/${user.id}/driver-license-verification`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { verified: false },
    });
    assert.equal((await pickup()).response.status, 409);
    await request('/customers/me', {
      method: 'PATCH',
      cookie: fixture.customer,
      body: { driverLicenseCategories: ['A'] },
    });
    await request(`/customers/${user.id}/driver-license-verification`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { verified: true },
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
    await verifyRentalLicense(fixture.customer, fixture.admin);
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

  it('applies deposits to charges, serializes concurrent refunds and preserves a reversible audit trail', async () => {
    const fixture = await createRentalFixture();
    const deposit = await request('/payments', {
      method: 'POST',
      cookie: fixture.admin,
      body: {
        reservationId: fixture.reservationId,
        kind: 'DEPOSIT',
        method: 'SIMULATED',
        amount: 5000,
      },
    });
    assert.equal(deposit.response.status, 201);
    const depositId = String(getObject(deposit.body).id);
    assert.equal(
      (
        await request(`/payments/${depositId}/status`, {
          method: 'PATCH',
          cookie: fixture.admin,
          body: { status: 'PAID' },
        })
      ).response.status,
      200,
    );
    const charge = await request(`/reservations/admin/${fixture.reservationId}/charges`, {
      method: 'POST',
      cookie: fixture.admin,
      body: { kind: 'DAMAGE', description: 'Scratched bumper', amount: 4000 },
    });
    assert.equal(charge.response.status, 201);
    const chargeId = String(getObject(charge.body).id);
    const apply = (amount: number, cookie = fixture.admin) =>
      request(`/payments/${depositId}/deposit-applications`, {
        method: 'POST',
        cookie,
        body: { chargeId, amount },
      });
    assert.equal((await apply(1000, fixture.customer)).response.status, 403);
    assert.equal((await apply(1000)).response.status, 409);
    await dataSource.query('UPDATE reservations SET "startAt" = $1 WHERE id = $2', [
      new Date(Date.now() - 1000),
      fixture.reservationId,
    ]);
    assert.equal(
      (
        await request(`/reservations/admin/${fixture.reservationId}/pickup`, {
          method: 'PATCH',
          cookie: fixture.admin,
          body: { odometerKm: 100 },
        })
      ).response.status,
      200,
    );
    assert.equal(
      (
        await request(`/reservations/admin/${fixture.reservationId}/return`, {
          method: 'PATCH',
          cookie: fixture.admin,
          body: { odometerKm: 110 },
        })
      ).response.status,
      200,
    );
    const first = await apply(1000);
    assert.equal(first.response.status, 201);
    for (const invalid of [
      { amount: 4001, currency: 'CZK', constraint: 'deposit_application_limit' },
      { amount: 1, currency: 'EUR', constraint: 'deposit_application_state' },
    ]) {
      await assert.rejects(
        dataSource.query(
          `INSERT INTO deposit_applications ("paymentId", "reservationId", "chargeId", amount, currency, "recordedBy")
        SELECT "paymentId", "reservationId", "chargeId", $2, $3, "recordedBy" FROM deposit_applications WHERE id = $1`,
          [getObject(first.body).id, invalid.amount, invalid.currency],
        ),
        (error) => hasConstraint(error, invalid.constraint),
      );
    }
    const statement = getObject(
      (
        await request(`/payments/reservations/${fixture.reservationId}/statement`, {
          cookie: fixture.customer,
        })
      ).body,
    );
    assert.equal(statement.depositHeld, 4000);
    assert.equal(statement.depositApplied, 1000);
    assert.equal(statement.rentalPaid, 1000);
    assert.equal(statement.depositRemaining, 0);
    const raced = await Promise.all([
      apply(3000),
      request(`/payments/${depositId}/refunds`, {
        method: 'POST',
        cookie: fixture.admin,
        body: { amount: 3000 },
      }),
    ]);
    assert.deepEqual(raced.map((value) => value.response.status).sort(), [201, 409]);
    const entriesResponse = await request(
      `/payments/reservations/${fixture.reservationId}/deposit-applications`,
      { cookie: fixture.customer },
    );
    assert.equal(entriesResponse.response.status, 200);
    assert.ok(Array.isArray(entriesResponse.body));
    const entries: unknown[] = entriesResponse.body;
    const voidCharge = () =>
      request(`/reservations/admin/${fixture.reservationId}/charges/${chargeId}/void`, {
        method: 'PATCH',
        cookie: fixture.admin,
      });
    assert.equal((await voidCharge()).response.status, 409);
    for (const value of entries) {
      assert.equal(
        (
          await request(`/payments/deposit-applications/${String(getObject(value).id)}/void`, {
            method: 'PATCH',
            cookie: fixture.admin,
          })
        ).response.status,
        200,
      );
    }
    assert.equal((await voidCharge()).response.status, 200);
    const remaining = getObject(
      (
        await request(`/payments/reservations/${fixture.reservationId}/statement`, {
          cookie: fixture.customer,
        })
      ).body,
    );
    assert.equal(remaining.depositApplied, 0);
    assert.equal(remaining.rentalPaid, 0);
    assert.equal(remaining.depositHeld, raced[1]?.response.status === 201 ? 2000 : 5000);
    await assert.rejects(
      dataSource.query('DELETE FROM deposit_applications WHERE id = $1', [
        getObject(first.body).id,
      ]),
      (error) => hasConstraint(error, 'deposit_application_immutable'),
    );
    await assert.rejects(
      dataSource.query('UPDATE deposit_applications SET amount = 1 WHERE id = $1', [
        getObject(first.body).id,
      ]),
      (error) => hasConstraint(error, 'deposit_application_immutable'),
    );
  });
  it('protects agreed prices, snapshots and billing rules after payment', async () => {
    const fixture = await createRentalFixture(false, {
      includedKmPerDay: 300,
      extraKmRate: 5,
      lateReturnHourlyRate: 200,
    });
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
    const paid = await request(`/payments/${String(getObject(payment.body).id)}/status`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { status: 'PAID' },
    });
    assert.equal(paid.response.status, 200);
    for (const assignment of [
      '"totalPrice" = 0',
      '"dailyRateSnapshot" = 2',
      "currency = 'EUR'",
      `"vehicleSnapshot" = '{}'::jsonb`,
      '"includedKmSnapshot" = 0',
      '"extraKmRateSnapshot" = 99',
      '"lateReturnHourlyRateSnapshot" = 999',
    ]) {
      await assert.rejects(
        dataSource.query(`UPDATE reservations SET ${assignment} WHERE id = $1`, [
          fixture.reservationId,
        ]),
        (error) => hasConstraint(error, 'reservation_terms_immutable'),
      );
    }
    const updated = await request(`/fleet/${fixture.vehicleId}`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { dailyRate: 2000, includedKmPerDay: 100, extraKmRate: 50, lateReturnHourlyRate: 500 },
    });
    assert.equal(updated.response.status, 200);
    const booking = getObject(
      (await request(`/reservations/${fixture.reservationId}`, { cookie: fixture.customer })).body,
    );
    assert.equal(booking.extraKmRateSnapshot, 5);
    assert.equal(booking.lateReturnHourlyRateSnapshot, 200);
    assert.equal(booking.dailyRateSnapshot, 1000);
    await dataSource.query('UPDATE reservations SET "totalPrice" = "totalPrice" WHERE id = $1', [
      fixture.reservationId,
    ]);
  });

  it('extends an actually picked-up rental while preserving rates, mileage and private driver history', async () => {
    const fixture = await createRentalFixture(false, {
      includedKmPerDay: 300,
      extraKmRate: 5,
      lateReturnHourlyRate: 200,
    });
    await dataSource.query('UPDATE reservations SET "startAt" = $1 WHERE id = $2', [
      new Date(Date.now() - 1000),
      fixture.reservationId,
    ]);
    const pickup = await request(`/reservations/admin/${fixture.reservationId}/pickup`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { odometerKm: 100 },
    });
    assert.equal(pickup.response.status, 200);
    assert.ok(app);
    const service = app.get(ReservationsService);
    const customer = await dataSource
      .getRepository(User)
      .findOneByOrFail({ email: 'rental-customer@example.com' });
    const before = await dataSource
      .getRepository(Reservation)
      .findOneByOrFail({ id: fixture.reservationId });
    const input = {
      reservationId: before.id,
      startAt: before.startAt,
      endAt: new Date(before.endAt.getTime() + 86_400_000),
    };
    const quote = await service.quoteChangeForCustomer(customer.id, input);
    const changed = await service.changeForCustomer(
      customer.id,
      {
        ...input,
        quoteFingerprint: quote.fingerprint,
        quotedTotalPriceCents: quote.totalPriceCents,
        quotedCurrency: quote.currency,
      },
      AuditSource.MCP,
    );
    assert.equal(changed.endAt.toISOString(), input.endAt.toISOString());
    assert.equal(changed.totalPrice, quote.totalPrice);
    assert.equal(changed.includedKmSnapshot, before.includedKmSnapshot);
    assert.equal(changed.dailyRateSnapshot, before.dailyRateSnapshot);
    const after = await dataSource.getRepository(Reservation).findOneByOrFail({ id: before.id });
    assert.deepEqual(after.driverVerificationSnapshot, before.driverVerificationSnapshot);
    await assert.rejects(
      service.quoteChangeForCustomer(customer.id, {
        ...input,
        endAt: before.endAt,
      }),
    );
  });

  it('captures private driver history at pickup and keeps it after profile changes', async () => {
    const fixture = await createRentalFixture();
    const endpoint = `/reservations/admin/${fixture.reservationId}/driver-verification`;
    assert.equal((await request(endpoint)).response.status, 401);
    assert.equal((await request(endpoint, { cookie: fixture.customer })).response.status, 403);
    assert.equal(
      getObject((await request(endpoint, { cookie: fixture.admin })).body).snapshot,
      null,
    );
    await dataSource.query('UPDATE reservations SET "startAt" = $1 WHERE id = $2', [
      new Date(Date.now() - 1000),
      fixture.reservationId,
    ]);
    const pickup = await request(`/reservations/admin/${fixture.reservationId}/pickup`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { odometerKm: 100 },
    });
    assert.equal(pickup.response.status, 200);
    assert.equal('driverVerificationSnapshot' in getObject(pickup.body), false);
    const before = getObject((await request(endpoint, { cookie: fixture.admin })).body).snapshot;
    assert.ok(getObject(before).driverLicenseNumber);
    assert.ok(getObject(before).verifiedBy);
    const update = await request('/customers/me', {
      method: 'PATCH',
      cookie: fixture.customer,
      body: { driverLicenseNumber: 'CHANGED12345' },
    });
    assert.equal(update.response.status, 200);
    assert.equal(getObject(update.body).driverLicenseVerifiedAt, null);
    assert.deepEqual(
      getObject((await request(endpoint, { cookie: fixture.admin })).body).snapshot,
      before,
    );
    await assert.rejects(
      dataSource.query(
        'UPDATE reservations SET "driverVerificationSnapshot" = NULL WHERE id = $1',
        [fixture.reservationId],
      ),
      (error) => hasConstraint(error, 'driver_snapshot_immutable'),
    );
    const returned = await request(`/reservations/admin/${fixture.reservationId}/return`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { odometerKm: 110 },
    });
    assert.equal(returned.response.status, 200);
    assert.deepEqual(
      getObject((await request(endpoint, { cookie: fixture.admin })).body).snapshot,
      before,
    );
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

  it('creates return charges exactly once under concurrent return requests', async () => {
    const fixture = await createRentalFixture(false, {
      includedKmPerDay: 0,
      extraKmRate: 5.25,
      lateReturnHourlyRate: 200,
    });
    await dataSource.query('UPDATE reservations SET "startAt" = $1 WHERE id = $2', [
      new Date(Date.now() - 1000),
      fixture.reservationId,
    ]);
    assert.equal(
      (
        await request(`/reservations/admin/${fixture.reservationId}/pickup`, {
          method: 'PATCH',
          cookie: fixture.admin,
          body: { odometerKm: 100 },
        })
      ).response.status,
      200,
    );
    // Move the deadline after pickup to model a late return without waiting in real time.
    await dataSource.query('UPDATE reservations SET "endAt" = $1 WHERE id = $2', [
      new Date(Date.now() - 1),
      fixture.reservationId,
    ]);
    const endpoint = `/reservations/admin/${fixture.reservationId}/return`;
    const responses = await Promise.all(
      [1, 2].map(() =>
        request(endpoint, {
          method: 'PATCH',
          cookie: fixture.admin,
          body: { odometerKm: 150 },
        }),
      ),
    );
    assert.deepEqual(responses.map((r) => r.response.status).sort(), [200, 409]);
    const charges: unknown = await dataSource.query(
      'SELECT kind, amount, source FROM reservation_charges WHERE "reservationId" = $1 ORDER BY source',
      [fixture.reservationId],
    );
    assert.deepEqual(charges, [
      { kind: 'LATE_RETURN', amount: '200.00', source: 'RETURN_LATE' },
      { kind: 'MILEAGE', amount: '262.50', source: 'RETURN_MILEAGE' },
    ]);
  });

  it('rolls back vehicle state and charges if the combined bill exceeds its limit', async () => {
    const fixture = await createRentalFixture(false, {
      includedKmPerDay: 0,
      extraKmRate: 99999999.99,
    });
    await dataSource.query('UPDATE reservations SET "startAt" = $1 WHERE id = $2', [
      new Date(Date.now() - 1000),
      fixture.reservationId,
    ]);
    assert.equal(
      (
        await request(`/reservations/admin/${fixture.reservationId}/pickup`, {
          method: 'PATCH',
          cookie: fixture.admin,
          body: { odometerKm: 100 },
        })
      ).response.status,
      200,
    );
    const endpoint = `/reservations/admin/${fixture.reservationId}/return`;
    assert.equal(
      (
        await request(endpoint, {
          method: 'PATCH',
          cookie: fixture.admin,
          body: { odometerKm: 101 },
        })
      ).response.status,
      400,
    );
    const vehicle = getObject(
      (await request(`/fleet/${fixture.vehicleId}`, { cookie: fixture.admin })).body,
    );
    assert.equal(vehicle.status, 'RENTED');
    assert.equal(vehicle.odometerKm, 100);
    const booking = getObject(
      (await request(`/reservations/${fixture.reservationId}`, { cookie: fixture.customer })).body,
    );
    assert.equal(booking.status, 'CONFIRMED');
    assert.equal(booking.returnAt, null);
    assert.deepEqual(
      await dataSource.query('SELECT id FROM reservation_charges WHERE "reservationId" = $1', [
        fixture.reservationId,
      ]),
      [],
    );
    assert.equal(
      (
        await request(endpoint, {
          method: 'PATCH',
          cookie: fixture.admin,
          body: { odometerKm: 100 },
        })
      ).response.status,
      200,
    );
  });

  it('requires renewed approval when mileage or late-return terms change', async () => {
    const fixture = await createRentalFixture();
    const current = getObject(
      (await request(`/reservations/${fixture.reservationId}`, { cookie: fixture.customer })).body,
    );
    assert.equal(typeof current.endAt, 'string');
    const start = new Date(String(current.endAt)).getTime() + 60000;
    const input = {
      vehicleId: fixture.vehicleId,
      startAt: new Date(start).toISOString(),
      endAt: new Date(start + 86400000).toISOString(),
    };
    const quote = await request('/reservations/quote', { method: 'POST', body: input });
    assert.equal(quote.response.status, 200);
    const changed = await request(`/fleet/${fixture.vehicleId}`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { includedKmPerDay: 100, extraKmRate: 5, lateReturnHourlyRate: 200 },
    });
    assert.equal(changed.response.status, 200);
    const rejected = await request('/reservations', {
      method: 'POST',
      cookie: fixture.customer,
      body: { ...input, quoteFingerprint: getObject(quote.body).fingerprint },
    });
    assert.equal(rejected.response.status, 409);
    const renewed = await request('/reservations/quote', { method: 'POST', body: input });
    assert.equal(renewed.response.status, 200);
    const accepted = await request('/reservations', {
      method: 'POST',
      cookie: fixture.customer,
      body: { ...input, quoteFingerprint: getObject(renewed.body).fingerprint },
    });
    assert.equal(accepted.response.status, 201);
    assert.equal(
      getObject(accepted.body).includedKmSnapshot,
      getObject(renewed.body).includedKmSnapshot,
    );
    assert.equal(getObject(accepted.body).extraKmRateSnapshot, 5);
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

  it('validates weekly opening hours and enforces branch-local planned pickup and return times', async () => {
    const fixture = await createRentalFixture();
    const hours = [
      { dayOfWeek: 1, opensAt: '08:00', closesAt: '12:00' },
      { dayOfWeek: 1, opensAt: '13:00', closesAt: '18:00' },
    ];
    const saved = await request('/branches/Rental%20start', {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { openingHours: hours, timeZone: 'Europe/Prague' },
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
      body: { openingHours: [] },
    });
    assert.equal(closedDestination.response.status, 200);
    assert.equal(
      (
        await request('/reservations/quote', {
          method: 'POST',
          body: {
            vehicleId: fixture.vehicleId,
            startAt: '2026-11-02T07:00:00Z',
            endAt: '2026-11-09T07:00:00Z',
            returnBranchId: destinationId,
          },
        })
      ).response.status,
      409,
    );
    const startAt = '2026-11-02T07:00:00Z';
    const endAt = '2026-11-09T07:00:00Z';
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
      ['2026-11-16T06:59:00Z', '2026-11-23T07:00:00Z'],
      ['2026-11-16T07:00:00Z', '2026-11-23T11:00:00Z'],
      ['2026-11-16T07:00:00Z', '2026-11-23T17:00:00Z'],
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
        '2026-11-02T06:59:00Z',
        bookingId,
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
      body: { openingHours: [] },
    });
    assert.equal(closed.response.status, 200);
    const pickup = await request(`/reservations/admin/${fixture.reservationId}/pickup`, {
      method: 'PATCH',
      cookie: fixture.admin,
      body: { odometerKm: 100 },
    });
    assert.equal(pickup.response.status, 409);
    assert.equal(
      (await dataSource.getRepository(Reservation).findOneByOrFail({ id: fixture.reservationId }))
        .pickupAt,
      null,
    );
  });
});
