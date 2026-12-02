import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { DataSource } from 'typeorm';

import { Vehicle } from '../../modules/vehicles/entities/vehicle.entity';
import { VehicleImage } from '../../modules/vehicles/entities/vehicle-image.entity';
import dataSource from '../data-source';
import { DEMO_VEHICLES, DEMO_VEHICLE_IMAGES } from '../seeds/demo-fleet.data';
import { assertSafeE2eDatabase } from './test-database.guard';

describe('first development startup', () => {
  const originalEnvironment = process.env.NODE_ENV;

  before(async () => {
    assertSafeE2eDatabase();
    await dataSource.initialize();
    // Exercise actual startup from an empty schema in the dedicated test database.
    await dataSource.query('DROP SCHEMA public CASCADE');
    await dataSource.query('CREATE SCHEMA public');
    await dataSource.destroy();
    process.env.NODE_ENV = 'development';
  });

  after(() => {
    if (originalEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnvironment;
  });

  it('migrates before seeding and skips deleted demo data on subsequent startups', async () => {
    const { bootstrap } = await import('../../main');
    const [first, concurrent] = await Promise.all([
      bootstrap({ port: 0, host: '127.0.0.1' }),
      bootstrap({ port: 0, host: '127.0.0.1' }),
    ]);
    try {
      assert.equal(await concurrent.get(DataSource).getRepository(Vehicle).count(), 46);
      const source = first.get(DataSource);
      assert.equal(await source.showMigrations(), false);
      assert.equal(await source.getRepository(Vehicle).count(), 46);
      const photos = await source
        .getRepository(VehicleImage)
        .find({ order: { vehicleId: 'ASC', position: 'ASC' } });
      assert.equal(photos.length, 57);
      assert.deepEqual(
        photos.map(({ vehicleId, url, position, description }) => ({
          vehicleId,
          url,
          position,
          description,
        })),
        DEMO_VEHICLE_IMAGES,
      );
      const history: unknown = await source.query('SELECT name FROM database_seeds');
      assert.deepEqual(history, [{ name: 'demo-fleet' }]);
      const response = await fetch(`${await first.getUrl()}/api/health`);
      assert.equal(response.status, 200);
      await source.getRepository(Vehicle).delete(DEMO_VEHICLES[0]!.id);
    } finally {
      await Promise.all([first.close(), concurrent.close()]);
    }

    const second = await bootstrap({ port: 0, host: '127.0.0.1' });
    try {
      assert.equal(await second.get(DataSource).getRepository(Vehicle).count(), 45);
      const history: unknown = await second
        .get(DataSource)
        .query('SELECT name FROM database_seeds');
      assert.deepEqual(history, [{ name: 'demo-fleet' }]);
    } finally {
      await second.close();
    }
  });
});
