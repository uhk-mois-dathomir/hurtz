import assert from 'node:assert/strict';
import { after, afterEach, before, describe, it } from 'node:test';
import { Branch } from '../../modules/branches/entities/branch.entity';
import { Vehicle } from '../../modules/vehicles/entities/vehicle.entity';
import { VehicleEvent } from '../../modules/vehicles/entities/vehicle-event.entity';
import dataSource from '../data-source';
import { DEMO_VEHICLES } from '../seeds/demo-fleet.data';
import { seedDemoFleet } from '../seeds/seed-demo-fleet';
import { assertSafeE2eDatabase } from './test-database.guard';

describe('demo seed PostgreSQL regression', () => {
  before(async () => {
    assertSafeE2eDatabase();
    await dataSource.initialize();
    await dataSource.runMigrations();
  });
  afterEach(async () => {
    assertSafeE2eDatabase();
    await dataSource.query(
      'TRUNCATE TABLE reservations, vehicle_events, vehicles, branches RESTART IDENTITY CASCADE',
    );
  });
  after(async () => {
    if (dataSource.isInitialized) await dataSource.destroy();
  });
  it('is idempotent and creates 34 vehicle history events', async () => {
    assert.deepEqual(await seedDemoFleet(dataSource), { branchesCreated: 2, vehiclesCreated: 34 });
    assert.deepEqual(await seedDemoFleet(dataSource), { branchesCreated: 0, vehiclesCreated: 0 });
    assert.equal(await dataSource.getRepository(Branch).count(), 2);
    assert.equal(await dataSource.getRepository(Vehicle).count(), 34);
    assert.equal(await dataSource.getRepository(VehicleEvent).count(), 34);
  });
  it('permits a no-op rerun after a branch is disabled, but refuses a new car there', async () => {
    await seedDemoFleet(dataSource);
    const first = DEMO_VEHICLES[0]!;
    const branches = dataSource.getRepository(Branch);
    const vehicles = dataSource.getRepository(Vehicle);
    await branches.update(first.branchId, { isActive: false });

    assert.deepEqual(await seedDemoFleet(dataSource), { branchesCreated: 0, vehiclesCreated: 0 });

    await vehicles.delete(first.id);
    await assert.rejects(() => seedDemoFleet(dataSource), /Demo branch is inactive/);
    assert.equal(await vehicles.count(), 33);
    assert.equal(
      (await branches.findOneByOrFail({ id: first.branchId })).isActive,
      false,
    );
  });

  it('uses the current branch name when re-creating a removed car', async () => {
    await seedDemoFleet(dataSource);
    const first = DEMO_VEHICLES[0]!;
    const branches = dataSource.getRepository(Branch);
    const vehicles = dataSource.getRepository(Vehicle);
    const newBranchName = 'Hurtz – Kukleny nové jméno';

    await branches.update(first.branchId, { name: newBranchName });
    await vehicles.delete(first.id);

    assert.deepEqual(await seedDemoFleet(dataSource), { branchesCreated: 0, vehiclesCreated: 1 });
    assert.equal((await vehicles.findOneByOrFail({ id: first.id })).branchName, newBranchName);
    assert.equal(await dataSource.getRepository(VehicleEvent).count(), 34);
  });

  it('preserves an edited demo vehicle', async () => {
    await seedDemoFleet(dataSource);
    const original = DEMO_VEHICLES[0]!;
    await dataSource.getRepository(Vehicle).update(original.id, {
      vin: 'TMB26HRTZ99999999',
      odometerKm: original.odometerKm + 500,
    });
    assert.deepEqual(await seedDemoFleet(dataSource), { branchesCreated: 0, vehiclesCreated: 0 });
    const saved = await dataSource.getRepository(Vehicle).findOneByOrFail({ id: original.id });
    assert.equal(saved.vin, 'TMB26HRTZ99999999');
    assert.equal(saved.odometerKm, original.odometerKm + 500);
  });
  it('rejects an unrelated row even if UUID, VIN and registration plate match', async () => {
    const first = DEMO_VEHICLES[0]!;
    const repository = dataSource.getRepository(Vehicle);
    await dataSource.getRepository(Branch).insert([
      { id: 'be1378c2-82cc-413b-9430-000000000001', name: 'Hurtz – Kukleny' },
      { id: 'be1378c2-82cc-413b-9430-000000000002', name: 'Hurtz – Moravské Předměstí' },
    ]);
    await repository.insert(first);
    await assert.rejects(() => seedDemoFleet(dataSource), /Demo vehicle ID collides/);
    assert.equal(await repository.count(), 1);
    assert.equal(await dataSource.getRepository(VehicleEvent).count(), 0);
  });

  it('rejects foreign vehicle using demo UUID', async () => {
    await seedDemoFleet(dataSource);
    const original = DEMO_VEHICLES[0]!;
    const repository = dataSource.getRepository(Vehicle);
    await repository.delete(original.id);
    await repository.insert({
      ...original,
      vin: 'TMB26HRTZ88888888',
      registrationPlate: 'FOREIGN-1',
    });
    await assert.rejects(() => seedDemoFleet(dataSource), /Demo vehicle ID collides/);
    assert.equal(await repository.count(), 34);
  });

  it('rejects a foreign vehicle using the demo plate with another UUID', async () => {
    await seedDemoFleet(dataSource);
    const first = DEMO_VEHICLES[0]!;
    const repository = dataSource.getRepository(Vehicle);
    await repository.delete(first.id);
    await repository.insert({
      ...first,
      id: 'de9b8088-82b0-4780-8934-111111111111',
      vin: 'TMB26HRTZ77777777',
    });
    await assert.rejects(
      () => seedDemoFleet(dataSource),
      /Demo VIN or registration plate belongs to another vehicle/,
    );
    assert.equal(await repository.count(), 34);
  });
});
