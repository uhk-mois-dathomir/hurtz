import 'reflect-metadata';

import { In, type DataSource } from 'typeorm';

import dataSource from '../data-source';
import { initializeDataSource } from '../initialize-data-source';
import { Branch } from '../../modules/branches/entities/branch.entity';
import { Vehicle } from '../../modules/vehicles/entities/vehicle.entity';
import {
  VehicleEvent,
  VehicleEventType,
} from '../../modules/vehicles/entities/vehicle-event.entity';
import { VehicleImage } from '../../modules/vehicles/entities/vehicle-image.entity';
import { DEMO_BRANCHES, DEMO_VEHICLE_IMAGES, DEMO_VEHICLES } from './demo-fleet.data';

export async function seedDemoFleet(
  source: DataSource,
): Promise<{ branchesCreated: number; vehiclesCreated: number }> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo fleet seeding is disabled when NODE_ENV=production');
  }
  if (!source.isInitialized) {
    throw new Error('Initialize the data source and run migrations before seeding');
  }

  return source.transaction(async (manager) => {
    // Serialize only demo-seed runs without locking normal fleet or reservation writes.
    await manager.query('SELECT pg_advisory_xact_lock(145843, 20261010)');

    const completed: unknown = await manager.query(
      'SELECT name FROM database_seeds WHERE name = $1',
      ['demo-fleet'],
    );
    if (!Array.isArray(completed)) throw new Error('Invalid seed history response');
    if (completed.length > 0) return { branchesCreated: 0, vehiclesCreated: 0 };

    const branchRepository = manager.getRepository(Branch);
    const vehicleRepository = manager.getRepository(Vehicle);
    const eventRepository = manager.getRepository(VehicleEvent);
    const imageRepository = manager.getRepository(VehicleImage);
    const branches = Object.values(DEMO_BRANCHES);

    const existingBranchIds = new Set(
      (await branchRepository.findBy({ id: In(branches.map((branch) => branch.id)) })).map(
        (branch) => branch.id,
      ),
    );
    // Never replace manually edited branches or fleet rows during repeated seeding.
    for (const branch of branches) {
      if (!existingBranchIds.has(branch.id)) {
        await branchRepository.createQueryBuilder().insert().values(branch).orIgnore().execute();
      }
    }

    const persistedBranches = await branchRepository.findBy({
      id: In(branches.map((branch) => branch.id)),
    });
    if (persistedBranches.length !== branches.length) {
      throw new Error('Demo branch identifier/name conflicts with an existing branch');
    }
    const byBranchId = new Map(persistedBranches.map((branch) => [branch.id, branch]));

    const preexistingVehicles = await vehicleRepository.find({
      where: [
        { id: In(DEMO_VEHICLES.map((vehicle) => vehicle.id)) },
        { registrationPlate: In(DEMO_VEHICLES.map((vehicle) => vehicle.registrationPlate)) },
        { vin: In(DEMO_VEHICLES.map((vehicle) => vehicle.vin)) },
      ],
    });
    const expectedById = new Map(DEMO_VEHICLES.map((vehicle) => [vehicle.id, vehicle]));
    const demoPlates = new Set(DEMO_VEHICLES.map((vehicle) => vehicle.registrationPlate));
    const demoVins = new Set(DEMO_VEHICLES.map((vehicle) => vehicle.vin));
    const existingDemoIds: string[] = [];

    for (const existing of preexistingVehicles) {
      if (!expectedById.has(existing.id)) {
        if (
          demoPlates.has(existing.registrationPlate) ||
          (existing.vin !== null && demoVins.has(existing.vin))
        ) {
          throw new Error('Demo VIN or registration plate belongs to another vehicle');
        }
        continue;
      }
      existingDemoIds.push(existing.id);
    }

    // Existing demo UUIDs must have a creation event written by the seed.
    // That event also proves the original name of a branch subsequently renamed by an admin.
    const creationEvents =
      existingDemoIds.length === 0
        ? []
        : await eventRepository.findBy({
            vehicleId: In(existingDemoIds),
            eventType: VehicleEventType.VEHICLE_CREATED,
          });
    const ownedEvents = creationEvents.filter(
      (event) => event.metadata?.source === 'demo-fleet-seed',
    );
    const ownedIds = new Set(ownedEvents.map((event) => event.vehicleId));
    for (const vehicleId of existingDemoIds) {
      if (!ownedIds.has(vehicleId)) {
        throw new Error('Demo vehicle ID collides with an unrelated existing vehicle');
      }
    }

    for (const expectedBranch of branches) {
      const persisted = byBranchId.get(expectedBranch.id);
      if (persisted === undefined) {
        throw new Error('Demo branch is missing: ' + expectedBranch.name);
      }
      if (
        persisted.name !== expectedBranch.name &&
        !ownedEvents.some((event) => event.branchName === expectedBranch.name)
      ) {
        // A renamed seeded branch has surviving vehicle creation events.
        // Without evidence, the same UUID could belong to an unrelated branch.
        throw new Error('Demo branch ID collides with an unrelated existing branch');
      }
    }

    const existingIds = new Set(preexistingVehicles.map((vehicle) => vehicle.id));
    const missing = DEMO_VEHICLES.filter((vehicle) => !existingIds.has(vehicle.id)).map(
      (vehicle) => {
        const branch = byBranchId.get(vehicle.branchId);
        if (branch === undefined) {
          throw new Error('Missing demo branch for vehicle: ' + vehicle.id);
        }
        // Keep idempotent runs read-only after an admin disables a branch.
        // Only block new demo cars from being placed at a disabled location.
        if (!branch.isActive) {
          throw new Error('Demo branch is inactive: ' + branch.name);
        }
        return {
          ...vehicle,
          branchName: branch.name,
          latitude: branch.latitude,
          longitude: branch.longitude,
        };
      },
    );

    if (missing.length > 0) {
      await vehicleRepository.insert(missing);
      const missingIds = new Set(missing.map((vehicle) => vehicle.id));
      const photos = DEMO_VEHICLE_IMAGES.filter((image) => missingIds.has(image.vehicleId));
      if (photos.length > 0) {
        // TypeORM attaches generated IDs to inserted objects; keep seed fixtures immutable.
        await imageRepository.insert(photos.map((photo) => ({ ...photo })));
      }
      await eventRepository.insert(
        missing.map((vehicle) => ({
          vehicleId: vehicle.id,
          eventType: VehicleEventType.VEHICLE_CREATED,
          actorUserId: null,
          status: vehicle.status,
          odometerKm: vehicle.odometerKm,
          branchName: vehicle.branchName,
          latitude: vehicle.latitude,
          longitude: vehicle.longitude,
          metadata: { source: 'demo-fleet-seed' },
        })),
      );
    }

    await manager.query('INSERT INTO database_seeds (name) VALUES ($1)', ['demo-fleet']);

    return {
      branchesCreated: branches.length - existingBranchIds.size,
      vehiclesCreated: missing.length,
    };
  });
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo fleet seeding is disabled when NODE_ENV=production');
  }
  const source = await initializeDataSource(dataSource.options);
  try {
    const result = await seedDemoFleet(source);
    console.log(
      'Demo fleet seed: ' +
        result.branchesCreated +
        ' branches created, ' +
        result.vehiclesCreated +
        ' vehicles created (completed seeds skipped).',
    );
  } finally {
    await source.destroy();
  }
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
