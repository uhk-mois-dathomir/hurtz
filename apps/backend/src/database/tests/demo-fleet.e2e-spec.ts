import assert from 'node:assert/strict';
import { after, afterEach, before, describe, it } from 'node:test';

import { Branch } from '../../modules/branches/entities/branch.entity';
import { Vehicle } from '../../modules/vehicles/entities/vehicle.entity';
import {
  VehicleEvent,
  VehicleEventType,
} from '../../modules/vehicles/entities/vehicle-event.entity';
import dataSource from '../data-source';
import { DEMO_BRANCHES, DEMO_VEHICLES } from '../seeds/demo-fleet.data';
import { seedDemoFleet } from '../seeds/seed-demo-fleet';
import { assertSafeE2eDatabase } from './test-database.guard';

describe('demo fleet seed PostgreSQL regression', () => {
  before(async () => {
    assertSafeE2eDatabase();
    await dataSource.initialize();
    await dataSource.runMigrations();
    // The first case must start empty, even after an interrupted earlier test run.
    await dataSource.query(
      'TRUNCATE TABLE database_seeds, reservations, vehicle_events, vehicles, branches RESTART IDENTITY CASCADE',
    );
  });

  afterEach(async () => {
    assertSafeE2eDatabase();
    await dataSource.query(
      'TRUNCATE TABLE database_seeds, reservations, vehicle_events, vehicles, branches RESTART IDENTITY CASCADE',
    );
  });

  after(async () => {
    if (dataSource.isInitialized) await dataSource.destroy();
  });

  it('creates exactly two branches, 34 cars and their history only once', async () => {
    assert.deepEqual(await seedDemoFleet(dataSource), {
      branchesCreated: 2,
      vehiclesCreated: 34,
    });
    assert.deepEqual(await seedDemoFleet(dataSource), {
      branchesCreated: 0,
      vehiclesCreated: 0,
    });
    const branches = await dataSource.getRepository(Branch).find();
    const vehicles = await dataSource.getRepository(Vehicle).find();
    const events = await dataSource.getRepository(VehicleEvent).find();

    assert.equal(branches.length, 2);
    assert.equal(vehicles.length, 34);
    assert.equal(events.length, 34);
    assert.ok(
      events.every(
        (event) =>
          event.eventType === VehicleEventType.VEHICLE_CREATED &&
          event.metadata?.source === 'demo-fleet-seed',
      ),
    );
    for (const branch of Object.values(DEMO_BRANCHES)) {
      assert.equal(vehicles.filter((vehicle) => vehicle.branchId === branch.id).length, 17);
    }
  });

  it('serializes two simultaneous initial seed runs without duplicates', async () => {
    const results = await Promise.all([seedDemoFleet(dataSource), seedDemoFleet(dataSource)]);
    assert.deepEqual(
      results.map((result) => result.vehiclesCreated).sort((a, b) => a - b),
      [0, 34],
    );
    assert.equal(await dataSource.getRepository(Vehicle).count(), 34);
    assert.equal(await dataSource.getRepository(VehicleEvent).count(), 34);
  });

  it('does not restore a deleted vehicle after the first successful run', async () => {
    await seedDemoFleet(dataSource);
    const original = DEMO_VEHICLES[0]!;
    const vehicles = dataSource.getRepository(Vehicle);

    await vehicles.delete(original.id);
    assert.deepEqual(await seedDemoFleet(dataSource), {
      branchesCreated: 0,
      vehiclesCreated: 0,
    });
    assert.equal(await vehicles.count(), 33);
    assert.equal(await dataSource.getRepository(VehicleEvent).count(), 33);
  });

  it('preserves manual changes to the vehicle VIN and odometer', async () => {
    await seedDemoFleet(dataSource);
    const original = DEMO_VEHICLES[0]!;
    const vehicles = dataSource.getRepository(Vehicle);

    await vehicles.update(original.id, {
      vin: 'TMB26HRTZ99999999',
      odometerKm: original.odometerKm + 500,
    });
    assert.deepEqual(await seedDemoFleet(dataSource), {
      branchesCreated: 0,
      vehiclesCreated: 0,
    });
    const saved = await vehicles.findOneByOrFail({ id: original.id });
    assert.equal(saved.vin, 'TMB26HRTZ99999999');
    assert.equal(saved.odometerKm, original.odometerKm + 500);
  });

  it('skips seed validation and writes after branches are renamed or disabled', async () => {
    await seedDemoFleet(dataSource);
    const original = DEMO_VEHICLES[0]!;
    await dataSource.getRepository(Branch).update(original.branchId, {
      name: 'Renamed branch',
      isActive: false,
    });
    await dataSource.getRepository(Vehicle).delete(original.id);
    assert.deepEqual(await seedDemoFleet(dataSource), {
      branchesCreated: 0,
      vehiclesCreated: 0,
    });
    assert.equal(await dataSource.getRepository(Vehicle).count(), 33);
  });

  it('does not mark a failed seed complete and allows a corrected retry', async () => {
    await dataSource.getRepository(Branch).insert({
      id: DEMO_BRANCHES.kukleny.id,
      name: 'Conflicting branch',
    });
    await assert.rejects(() => seedDemoFleet(dataSource), /Demo branch ID collides/);
    const rows: unknown = await dataSource.query('SELECT name FROM database_seeds');
    assert.deepEqual(rows, []);
    await dataSource.getRepository(Branch).delete(DEMO_BRANCHES.kukleny.id);
    assert.deepEqual(await seedDemoFleet(dataSource), {
      branchesCreated: 2,
      vehiclesCreated: 34,
    });
  });

  it('keeps completion history across database reconnections', async () => {
    await seedDemoFleet(dataSource);
    const original = DEMO_VEHICLES[0]!;
    await dataSource.getRepository(Vehicle).delete(original.id);
    await dataSource.destroy();
    await dataSource.initialize();
    assert.deepEqual(await seedDemoFleet(dataSource), {
      branchesCreated: 0,
      vehiclesCreated: 0,
    });
    assert.equal(await dataSource.getRepository(Vehicle).count(), 33);
  });

  it('rejects a foreign branch that already uses a demo branch UUID', async () => {
    await dataSource.getRepository(Branch).insert({
      id: DEMO_BRANCHES.kukleny.id,
      name: 'Unrelated branch',
      isActive: true,
    });
    await assert.rejects(() => seedDemoFleet(dataSource), /Demo branch ID collides/);
    // The attempted creation of the other branch must be rolled back.
    assert.equal(await dataSource.getRepository(Branch).count(), 1);
    assert.equal(await dataSource.getRepository(Vehicle).count(), 0);
  });

  it('rejects an unrelated vehicle even when its UUID, VIN and plate match', async () => {
    await dataSource
      .getRepository(Branch)
      .insert(Object.values(DEMO_BRANCHES).map((branch) => ({ ...branch })));
    const original = DEMO_VEHICLES[0]!;
    await dataSource.getRepository(Vehicle).insert(original);

    await assert.rejects(() => seedDemoFleet(dataSource), /Demo vehicle ID collides/);
    assert.equal(await dataSource.getRepository(Vehicle).count(), 1);
    assert.equal(await dataSource.getRepository(VehicleEvent).count(), 0);
  });
});
