import 'reflect-metadata';

import { In } from 'typeorm';

import dataSource from '../data-source';
import { Branch } from '../../modules/branches/entities/branch.entity';
import { Vehicle } from '../../modules/vehicles/entities/vehicle.entity';
import {
  VehicleEvent,
  VehicleEventType,
} from '../../modules/vehicles/entities/vehicle-event.entity';
import { DEMO_BRANCHES, DEMO_VEHICLES } from './demo-fleet.data';

export async function seedDemoFleet(): Promise<{ branchesCreated: number; vehiclesCreated: number }> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Demo fleet seeding is disabled when NODE_ENV=production');
  }

  await dataSource.initialize();
  try {
    return await dataSource.transaction(async (manager) => {
      const branchRepository = manager.getRepository(Branch);
      const vehicleRepository = manager.getRepository(Vehicle);
      const eventRepository = manager.getRepository(VehicleEvent);
      const branches = Object.values(DEMO_BRANCHES);

      const existingBranchIds = new Set(
        (await branchRepository.findBy({ id: In(branches.map((branch) => branch.id)) })).map(
          (branch) => branch.id,
        ),
      );
      // Never replace manually edited branches or fleet rows during repeated seeding.
      for (const branch of branches) {
        if (!existingBranchIds.has(branch.id)) {
          await branchRepository
            .createQueryBuilder()
            .insert()
            .values(branch)
            .orIgnore()
            .execute();
        }
      }

      const persistedBranches = await branchRepository.findBy({
        id: In(branches.map((branch) => branch.id)),
      });
      if (persistedBranches.length !== branches.length) {
        throw new Error('Demo branch identifier/name conflicts with an existing branch');
      }
      const byBranchId = new Map(persistedBranches.map((branch) => [branch.id, branch]));
      for (const branch of persistedBranches) {
        if (!branch.isActive) {
          throw new Error('Demo branch is inactive: ' + branch.name);
        }
      }

      const preexistingVehicles = await vehicleRepository.find({
        where: [
          { id: In(DEMO_VEHICLES.map((vehicle) => vehicle.id)) },
          { registrationPlate: In(DEMO_VEHICLES.map((vehicle) => vehicle.registrationPlate)) },
          { vin: In(DEMO_VEHICLES.map((vehicle) => vehicle.vin)) },
        ],
      });
      const seededIds = new Set(DEMO_VEHICLES.map((vehicle) => vehicle.id));
      const seededPlates = new Set(DEMO_VEHICLES.map((vehicle) => vehicle.registrationPlate));
      const seededVins = new Set(DEMO_VEHICLES.map((vehicle) => vehicle.vin));

      for (const existing of preexistingVehicles) {
        if (!seededIds.has(existing.id)) {
          if (seededPlates.has(existing.registrationPlate) || (existing.vin !== null && seededVins.has(existing.vin))) {
            throw new Error('Demo VIN or registration plate belongs to another vehicle');
          }
        }
      }

      const existingIds = new Set(preexistingVehicles.map((vehicle) => vehicle.id));
      const missing = DEMO_VEHICLES.filter((vehicle) => !existingIds.has(vehicle.id)).map(
        (vehicle) => {
          const branch = byBranchId.get(vehicle.branchId);
          if (branch === undefined) {
            throw new Error('Missing demo branch for vehicle: ' + vehicle.id);
          }
          return { ...vehicle, branchName: branch.name };
        },
      );

      if (missing.length > 0) {
        await vehicleRepository.insert(missing);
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

      return {
        branchesCreated: branches.length - existingBranchIds.size,
        vehiclesCreated: missing.length,
      };
    });
  } finally {
    await dataSource.destroy();
  }
}

if (require.main === module) {
  void seedDemoFleet()
    .then((result) => {
      console.log(
        'Demo fleet seed: ' +
          result.branchesCreated +
          ' branches created, ' +
          result.vehiclesCreated +
          ' vehicles created (existing entries preserved).',
      );
    })
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
}
