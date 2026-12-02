import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, it } from 'node:test';

import { In } from 'typeorm';

import { Branch } from '../../modules/branches/entities/branch.entity';
import {
  Reservation,
  ReservationStatus,
} from '../../modules/reservations/entities/reservation.entity';
import { PublicVehicleResponseDto } from '../../modules/vehicles/dto/public-vehicle-response.dto';
import {
  VehicleEvent,
  VehicleEventType,
} from '../../modules/vehicles/entities/vehicle-event.entity';
import { VehicleImage } from '../../modules/vehicles/entities/vehicle-image.entity';
import { Vehicle } from '../../modules/vehicles/entities/vehicle.entity';
import dataSource from '../data-source';
import { ExpandDemoFleet1796169601000 } from '../migrations/1796169601000-ExpandDemoFleet';
import { DEMO_BRANCHES, DEMO_VEHICLES, DEMO_VEHICLE_IMAGES } from '../seeds/demo-fleet.data';
import { seedDemoFleet } from '../seeds/seed-demo-fleet';
import { assertSafeE2eDatabase } from './test-database.guard';

const additions = DEMO_VEHICLES.slice(34);
const addedIds = additions.map((vehicle) => vehicle.id);
const previousBatch = 'demo-fleet-expansion-20261202';
const currentBatch = 'demo-fleet-expansion-20261202-v2';
const migration = new ExpandDemoFleet1796169601000();
const vehicles = () => dataSource.getRepository(Vehicle);
const images = () => dataSource.getRepository(VehicleImage);
const events = () => dataSource.getRepository(VehicleEvent);

async function clearFixtures(): Promise<void> {
  assertSafeE2eDatabase();
  await dataSource.query(
    'TRUNCATE TABLE database_seeds, reservations, vehicle_events, vehicles, branches RESTART IDENTITY CASCADE',
  );
}

async function applyExpansion(): Promise<void> {
  const runner = dataSource.createQueryRunner();
  await runner.startTransaction();
  try {
    await migration.up(runner);
    await runner.commitTransaction();
  } finally {
    if (runner.isTransactionActive) await runner.rollbackTransaction();
    await runner.release();
  }
}

async function snapshot() {
  const history: unknown = await dataSource.query('SELECT name FROM database_seeds ORDER BY name');
  return {
    vehicles: await vehicles().find({ order: { id: 'ASC' } }),
    images: await images().find({ order: { vehicleId: 'ASC', position: 'ASC' } }),
    events: await events().find({ order: { id: 'ASC' } }),
    branches: await dataSource.getRepository(Branch).find({ order: { id: 'ASC' } }),
    reservations: await dataSource.getRepository(Reservation).find({ order: { id: 'ASC' } }),
    history,
  };
}

async function expandedData() {
  return {
    vehicles: (
      await vehicles().find({
        where: { id: In(addedIds) },
        order: { id: 'ASC' },
        select: [
          'id',
          'make',
          'model',
          'registrationPlate',
          'vin',
          'category',
          'transmission',
          'fuelType',
          'seats',
          'dailyRate',
          'currency',
          'status',
          'isActive',
          'odometerKm',
          'branchId',
          'branchName',
          'latitude',
          'longitude',
        ],
      })
    ).map((vehicle) => ({ ...vehicle })),
    images: (
      await images().find({
        where: { vehicleId: In(addedIds) },
        order: { vehicleId: 'ASC', position: 'ASC' },
        select: ['vehicleId', 'url', 'position', 'description'],
      })
    ).map((image) => ({ ...image })),
  };
}

describe('demo fleet expansion migration on PostgreSQL', () => {
  before(async () => {
    assertSafeE2eDatabase();
    await dataSource.initialize();
    await dataSource.runMigrations();
  });
  beforeEach(async () => {
    await clearFixtures();
    await seedDemoFleet(dataSource);
    // Reproduce the already deployed base seed, keeping its completion history.
    await vehicles().delete({ id: In(addedIds) });
    assert.equal(await vehicles().count(), 34);
  });
  after(async () => {
    if (dataSource.isInitialized) {
      await clearFixtures();
      await dataSource.destroy();
    }
  });

  it('runs as a pending TypeORM migration over 34 cars and matches all seed data', async () => {
    const original = await snapshot();
    await dataSource.query('DELETE FROM migrations WHERE name = $1', [
      'ExpandDemoFleet1796169601000',
    ]);
    const executed = await dataSource.runMigrations();
    assert.deepEqual(
      executed.map((entry) => entry.name),
      ['ExpandDemoFleet1796169601000'],
    );
    assert.equal(await dataSource.showMigrations(), false);
    assert.deepEqual(await dataSource.query('SELECT name FROM database_seeds ORDER BY name'), [
      { name: 'demo-fleet' },
      { name: previousBatch },
      { name: currentBatch },
    ]);
    assert.equal(await vehicles().count(), 46);
    const migrated = await expandedData();
    assert.deepEqual(migrated.vehicles, additions);
    assert.deepEqual(
      migrated.images,
      DEMO_VEHICLE_IMAGES.filter((image) => addedIds.includes(image.vehicleId)),
    );
    assert.equal(
      await events().countBy({
        vehicleId: In(addedIds),
        eventType: VehicleEventType.VEHICLE_CREATED,
      }),
      12,
    );
    assert.ok(
      (await events().findBy({ vehicleId: In(addedIds) })).every(
        (event) => event.metadata?.source === 'demo-fleet-seed',
      ),
    );
    const saved = await snapshot();
    assert.deepEqual(
      saved.vehicles.filter((vehicle) => !addedIds.includes(vehicle.id)),
      original.vehicles,
    );
    assert.deepEqual(
      saved.images.filter((image) => !addedIds.includes(image.vehicleId)),
      original.images,
    );
    assert.deepEqual(
      saved.events.filter((event) => !addedIds.includes(event.vehicleId)),
      original.events,
    );
    assert.deepEqual(saved.branches, original.branches);
    assert.deepEqual(saved.reservations, original.reservations);
  });

  for (const isPreviousBatchRecorded of [false, true]) {
    it(`adds only four vans after eight existing cars (previous batch recorded: ${isPreviousBatchRecorded})`, async () => {
      await clearFixtures();
      await seedDemoFleet(dataSource);
      await vehicles().delete({ id: In(addedIds.slice(8)) });
      if (isPreviousBatchRecorded) {
        await dataSource.query('INSERT INTO database_seeds (name) VALUES ($1)', [previousBatch]);
        // A deleted vehicle in a completed older batch must not be resurrected.
        await vehicles().delete(addedIds[0]!);
      }
      await vehicles().update(addedIds[1]!, {
        dailyRate: 1234,
        odometerKm: 99999,
        model: 'Admin edited Leaf',
      });
      await images().update(
        { vehicleId: addedIds[1]!, position: 0 },
        { url: 'https://example.com/admin.jpg', description: 'Custom credited photograph' },
      );
      const original = await snapshot();
      await applyExpansion();
      const saved = await snapshot();
      assert.equal(saved.vehicles.length, isPreviousBatchRecorded ? 45 : 46);
      const newIds = addedIds.slice(8);
      assert.deepEqual(
        saved.vehicles.filter((vehicle) => !newIds.includes(vehicle.id)),
        original.vehicles,
      );
      assert.deepEqual(
        saved.images.filter((image) => !newIds.includes(image.vehicleId)),
        original.images,
      );
      assert.deepEqual(
        saved.events.filter((event) => !newIds.includes(event.vehicleId)),
        original.events,
      );
      assert.equal(saved.images.filter((image) => newIds.includes(image.vehicleId)).length, 4);
    });
  }

  it('is read-only on repeat, including after administrator changes and deletion', async () => {
    await applyExpansion();
    await vehicles().update(addedIds[1]!, { dailyRate: 1234, odometerKm: 99999 });
    await images().delete({ vehicleId: addedIds[1]! });
    await vehicles().delete(addedIds[0]!);
    const original = await snapshot();
    await applyExpansion();
    assert.deepEqual(await snapshot(), original);
    assert.deepEqual(await seedDemoFleet(dataSource), { branchesCreated: 0, vehiclesCreated: 0 });
    assert.deepEqual(await snapshot(), original);
  });

  it('uses current branch names and coordinates without modifying either branch', async () => {
    const branch = DEMO_BRANCHES.kukleny;
    await dataSource
      .getRepository(Branch)
      .update(branch.id, { name: 'Renamed Kukleny', latitude: 50.21, longitude: 15.81 });
    const original = await snapshot();
    await applyExpansion();
    for (const vehicle of await vehicles().findBy({ id: In(addedIds), branchId: branch.id })) {
      assert.equal(vehicle.branchName, 'Renamed Kukleny');
      assert.equal(vehicle.latitude, 50.21);
      assert.equal(vehicle.longitude, 15.81);
      const event = await events().findOneByOrFail({ vehicleId: vehicle.id });
      assert.equal(event.branchName, vehicle.branchName);
      assert.equal(event.latitude, vehicle.latitude);
      assert.equal(event.longitude, vehicle.longitude);
    }
    assert.deepEqual((await snapshot()).branches, original.branches);
    assert.deepEqual(
      (await snapshot()).vehicles.filter((vehicle) => !addedIds.includes(vehicle.id)),
      original.vehicles,
    );
  });

  it('skips before the first seed, then the seed produces the same 12 cars and 13 images', async () => {
    await applyExpansion();
    const migrated = await expandedData();
    await clearFixtures();
    await applyExpansion();
    assert.equal(await vehicles().count(), 0);
    assert.equal(await dataSource.getRepository(Branch).count(), 0);
    assert.deepEqual(await dataSource.query('SELECT name FROM database_seeds'), []);
    assert.deepEqual(await seedDemoFleet(dataSource), { branchesCreated: 2, vehiclesCreated: 46 });
    assert.deepEqual(await expandedData(), migrated);
  });

  it('does not insert partial demo data when branches exist but the base seed is incomplete', async () => {
    await clearFixtures();
    await dataSource.getRepository(Branch).insert(Object.values(DEMO_BRANCHES));
    const original = await snapshot();
    await applyExpansion();
    assert.deepEqual(await snapshot(), original);
  });

  for (const collision of ['UUID', 'VIN', 'registration plate']) {
    it(`rolls back the entire batch on a ${collision} collision`, async () => {
      const expected = additions[8]!;
      await vehicles().insert({
        ...expected,
        id: collision === 'UUID' ? expected.id : randomUUID(),
        vin: collision === 'VIN' ? expected.vin : 'VF726HRTZ99999999',
        registrationPlate:
          collision === 'registration plate' ? expected.registrationPlate : 'COLLISION',
      });
      const original = await snapshot();
      await assert.rejects(
        applyExpansion,
        collision === 'UUID' ? /kolize UUID/ : /kolize VIN\/SPZ/,
      );
      assert.deepEqual(await snapshot(), original);
    });
  }

  it('fails atomically when a required demo branch is inactive', async () => {
    await dataSource
      .getRepository(Branch)
      .update(DEMO_BRANCHES.moravskePredmesti.id, { isActive: false });
    const original = await snapshot();
    await assert.rejects(applyExpansion, /neaktivni/);
    assert.deepEqual(await snapshot(), original);
  });

  it('preserves reservations, galleries, administrative edits and operational history on up and down', async () => {
    const vehicle = await vehicles().findOneByOrFail({ id: DEMO_VEHICLES[0]!.id });
    await vehicles().update(vehicle.id, { dailyRate: 1111, odometerKm: 99999 });
    await images().update(
      { vehicleId: vehicle.id, position: 0 },
      { url: 'https://example.com/original-edited.jpg' },
    );
    const reservations = dataSource.getRepository(Reservation);
    await reservations.insert({
      vehicleId: vehicle.id,
      vehicleSnapshot: PublicVehicleResponseDto.fromEntity(vehicle),
      customerUserId: null,
      customerName: 'Existing customer',
      customerEmail: 'existing@example.test',
      startAt: new Date('2027-01-04T09:00:00Z'),
      endAt: new Date('2027-01-05T09:00:00Z'),
      dailyRateSnapshot: vehicle.dailyRate,
      rentalDays: 1,
      currency: 'CZK',
      totalPrice: vehicle.dailyRate,
      status: ReservationStatus.CONFIRMED,
    });
    const original = await snapshot();
    await applyExpansion();
    assert.deepEqual((await snapshot()).reservations, original.reservations);
    assert.deepEqual(
      (await snapshot()).vehicles.filter((item) => !addedIds.includes(item.id)),
      original.vehicles,
    );
    assert.deepEqual(
      (await snapshot()).images.filter((item) => !addedIds.includes(item.vehicleId)),
      original.images,
    );
    const van = await vehicles().findOneByOrFail({ id: addedIds[8]! });
    await reservations.insert({
      vehicleId: van.id,
      vehicleSnapshot: PublicVehicleResponseDto.fromEntity(van),
      customerName: 'Van customer',
      customerEmail: 'van@example.test',
      startAt: new Date('2027-01-04T09:00:00Z'),
      endAt: new Date('2027-01-05T09:00:00Z'),
      dailyRateSnapshot: van.dailyRate,
      rentalDays: 1,
      currency: 'CZK',
      totalPrice: van.dailyRate,
      status: ReservationStatus.CONFIRMED,
    });
    await events().insert({
      vehicleId: van.id,
      eventType: VehicleEventType.FLEET_UPDATED,
      status: van.status,
      odometerKm: van.odometerKm,
      metadata: { source: 'operational-history-test' },
    });
    const saved = await snapshot();
    await migration.down();
    assert.deepEqual(await snapshot(), saved);
  });

  it('recognizes migration-created vehicles if an incomplete seed later resumes', async () => {
    await applyExpansion();
    const original = await snapshot();
    await dataSource.query("DELETE FROM database_seeds WHERE name = 'demo-fleet'");
    assert.deepEqual(await seedDemoFleet(dataSource), { branchesCreated: 0, vehiclesCreated: 0 });
    const saved = await snapshot();
    assert.deepEqual(saved.vehicles, original.vehicles);
    assert.deepEqual(saved.images, original.images);
    assert.deepEqual(saved.events, original.events);
  });

  it('retains the production seed guard', async () => {
    const environment = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      await assert.rejects(() => seedDemoFleet(dataSource), /disabled.*production/);
    } finally {
      if (environment === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = environment;
    }
  });
});
