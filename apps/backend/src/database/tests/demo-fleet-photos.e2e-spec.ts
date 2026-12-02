import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';

import type { QueryRunner } from 'typeorm';

import { VehicleImage } from '../../modules/vehicles/entities/vehicle-image.entity';
import dataSource from '../data-source';
import { AddDemoFleetPhotos1793617503000 } from '../migrations/1793617503000-AddDemoFleetPhotos';
import { FixDemoFleetPhotos1796169600000 } from '../migrations/1796169600000-FixDemoFleetPhotos';
import { seedDemoFleet } from '../seeds/seed-demo-fleet';
import { DEMO_VEHICLE_IMAGES } from '../seeds/demo-fleet.data';
import { assertSafeE2eDatabase } from './test-database.guard';

const correctedVehicleNumbers = [
  3, 4, 5, 6, 8, 9, 10, 11, 13, 14, 15, 19, 21, 22, 23, 24, 25, 26, 27, 28, 30, 31, 32, 33,
];
const vehicleId = (number: number): string =>
  `c1b88374-398a-4d98-afe2-${String(number).padStart(12, '0')}`;

describe('demo fleet photo correction PostgreSQL migration', () => {
  let runner: QueryRunner;
  const migration = new FixDemoFleetPhotos1796169600000();
  const clearFixtures = async (): Promise<void> => {
    assertSafeE2eDatabase();
    await dataSource.query(
      'TRUNCATE TABLE database_seeds, reservations, vehicle_events, vehicles, branches RESTART IDENTITY CASCADE',
    );
  };
  const images = (): Promise<VehicleImage[]> =>
    runner.manager
      .getRepository(VehicleImage)
      .find({ order: { vehicleId: 'ASC', position: 'ASC' } });

  before(async () => {
    assertSafeE2eDatabase();
    await dataSource.initialize();
    await dataSource.runMigrations();
    await clearFixtures();
    await seedDemoFleet(dataSource);
  });

  beforeEach(async () => {
    runner = dataSource.createQueryRunner();
    await runner.startTransaction();
    // Reproduce production independently of any future changes to seed photos.
    await runner.query('DELETE FROM vehicle_images');
    await new AddDemoFleetPhotos1793617503000().up(runner);
  });

  afterEach(async () => {
    await runner.rollbackTransaction();
    await runner.release();
  });

  after(async () => {
    if (dataSource.isInitialized) {
      await clearFixtures();
      await dataSource.destroy();
    }
  });

  it('corrects all 24 original galleries and preserves other vehicles and attribution', async () => {
    const original = await images();
    assert.equal(original.length, 68);
    await migration.up(runner);
    const corrected = await images();
    assert.equal(corrected.length, 44);

    for (const number of correctedVehicleNumbers) {
      const gallery = corrected.filter((image) => image.vehicleId === vehicleId(number));
      assert.equal(gallery.length, 1, `vehicle ${number}`);
      assert.equal(gallery[0]?.position, 0);
      assert.equal(
        gallery[0]?.id,
        original.find((image) => image.vehicleId === vehicleId(number) && image.position === 0)?.id,
      );
    }
    const correctedIds = correctedVehicleNumbers.map(vehicleId);
    assert.deepEqual(
      corrected.filter((image) => !correctedIds.includes(image.vehicleId)),
      original.filter((image) => !correctedIds.includes(image.vehicleId)),
    );
    for (const number of [8, 30]) {
      const previous = original.find(
        (image) => image.vehicleId === vehicleId(number) && image.position === 1,
      )!;
      const current = corrected.find((image) => image.vehicleId === vehicleId(number))!;
      assert.equal(current.url, previous.url);
      assert.equal(current.description, previous.description);
    }
    const corolla = corrected.find((image) => image.vehicleId === vehicleId(13))!;
    assert.equal(
      corolla.url,
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7b/2019_Toyota_Corolla_Hybrid_Saloon.jpg/1280px-2019_Toyota_Corolla_Hybrid_Saloon.jpg',
    );
    assert.match(corolla.description, /Vauxford.*CC BY-SA 4.0/);
    const kona = corrected.find((image) => image.vehicleId === vehicleId(27))!;
    assert.equal(
      kona.url,
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/79/Hyundai_Kona_Electric_%28SX2%29_1X7A0862.jpg/1280px-Hyundai_Kona_Electric_%28SX2%29_1X7A0862.jpg',
    );
    assert.match(kona.description, /Alexander-93.*CC BY-SA 4.0/);
  });

  it('preserves changed URLs, reordered galleries, extra images and incomplete galleries', async () => {
    const repository = runner.manager.getRepository(VehicleImage);
    await repository.update(
      { vehicleId: vehicleId(3), position: 0 },
      { url: 'https://example.com/custom-primary.jpg' },
    );
    await repository.update(
      { vehicleId: vehicleId(4), position: 1 },
      { url: 'https://example.com/custom-secondary.jpg' },
    );
    await repository.update({ vehicleId: vehicleId(5), position: 1 }, { position: 2 });
    await repository.insert({
      vehicleId: vehicleId(6),
      position: 2,
      url: 'https://example.com/extra.jpg',
      description: 'Custom image',
    });
    await repository.delete({ vehicleId: vehicleId(8), position: 1 });
    await repository.delete({ vehicleId: vehicleId(9) });
    const original = await images();
    await migration.up(runner);
    const corrected = await images();
    const customIds = [3, 4, 5, 6, 8, 9].map(vehicleId);
    assert.deepEqual(
      corrected.filter((image) => customIds.includes(image.vehicleId)),
      original.filter((image) => customIds.includes(image.vehicleId)),
    );
    assert.equal(
      corrected.length,
      original.length - (correctedVehicleNumbers.length - customIds.length),
    );
  });

  it('gives clean installations the same corrected original photo URLs and positions', async () => {
    await migration.up(runner);
    const project = (image: Pick<VehicleImage, 'vehicleId' | 'url' | 'position'>) => ({
      vehicleId: image.vehicleId,
      url: image.url,
      position: image.position,
    });
    const originalIds = new Set(Array.from({ length: 34 }, (_, index) => vehicleId(index + 1)));
    assert.deepEqual(
      (await images()).map(project),
      DEMO_VEHICLE_IMAGES.filter((image) => originalIds.has(image.vehicleId)).map(project),
    );
  });

  it('can run again without changing corrected galleries', async () => {
    await migration.up(runner);
    const corrected = await images();
    await migration.up(runner);
    assert.deepEqual(await images(), corrected);
  });
});
