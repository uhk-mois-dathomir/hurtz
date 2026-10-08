import { environmentSchema } from '../../config/environment.schema';
import { Branch } from '../../modules/branches/entities/branch.entity';
import {
  FuelType, Transmission, Vehicle, VehicleCategory, VehicleStatus,
} from '../../modules/vehicles/entities/vehicle.entity';
import dataSource from '../data-source';

const environment = environmentSchema.parse(process.env);

const vehicles: ReadonlyArray<Partial<Vehicle>> = [
  {
    make: 'Skoda',
    model: 'Fabia',
    registrationPlate: '1H10001',
    vin: 'TMBJG7NE7L0123456',
    category: VehicleCategory.ECONOMY,
    transmission: Transmission.MANUAL,
    fuelType: FuelType.PETROL,
    seats: 5,
    dailyRate: 890,
    currency: 'CZK',
    status: VehicleStatus.AVAILABLE,
    odometerKm: 42_180,
    branchName: 'Hradec Kralove',
    latitude: 50.2092,
    longitude: 15.8328,
  },
  {
    make: 'Skoda',
    model: 'Octavia',
    registrationPlate: '1H10002',
    vin: 'TMBJG7NE7L0123457',
    category: VehicleCategory.COMPACT,
    transmission: Transmission.AUTOMATIC,
    fuelType: FuelType.DIESEL,
    seats: 5,
    dailyRate: 1290,
    currency: 'CZK',
    status: VehicleStatus.AVAILABLE,
    odometerKm: 76_540,
    branchName: 'Hradec Kralove',
    latitude: 50.2111,
    longitude: 15.8144,
  },
  {
    make: 'Toyota',
    model: 'RAV4',
    registrationPlate: '1E10001',
    vin: 'JTMBRREV00D123456',
    category: VehicleCategory.SUV,
    transmission: Transmission.AUTOMATIC,
    fuelType: FuelType.HYBRID,
    seats: 5,
    dailyRate: 1890,
    currency: 'CZK',
    status: VehicleStatus.AVAILABLE,
    odometerKm: 31_920,
    branchName: 'Pardubice',
    latitude: 50.0343,
    longitude: 15.7812,
  },
  {
    make: 'Volkswagen',
    model: 'Transporter',
    registrationPlate: '1E10002',
    vin: 'WV2ZZZ7HZJH012345',
    category: VehicleCategory.VAN,
    transmission: Transmission.MANUAL,
    fuelType: FuelType.DIESEL,
    seats: 8,
    dailyRate: 2190,
    currency: 'CZK',
    status: VehicleStatus.MAINTENANCE,
    odometerKm: 118_400,
    branchName: 'Pardubice',
    latitude: 50.0401,
    longitude: 15.7635,
  },
  {
    make: 'Tesla',
    model: 'Model 3',
    registrationPlate: '1A10001',
    vin: '5YJ3E1EA7KF012345',
    category: VehicleCategory.PREMIUM,
    transmission: Transmission.AUTOMATIC,
    fuelType: FuelType.ELECTRIC,
    seats: 5,
    dailyRate: 2490,
    currency: 'CZK',
    status: VehicleStatus.AVAILABLE,
    odometerKm: 22_610,
    branchName: 'Praha',
    latitude: 50.0755,
    longitude: 14.4378,
  },
];

const demoBranches = [
  { name: 'Hradec Kralove', latitude: 50.2092, longitude: 15.8328 },
  { name: 'Pardubice', latitude: 50.0343, longitude: 15.7812 },
  { name: 'Praha', latitude: 50.0755, longitude: 14.4378 },
] as const;


async function seedDemo(): Promise<void> {
  if (environment.NODE_ENV === 'production') {
    throw new Error('Demo data seeding is disabled in production');
  }

  await dataSource.initialize();
  try {
    if (await dataSource.showMigrations()) {
      throw new Error('Pending database migrations. Run pnpm db:migrate before seeding.');
    }

    // Never overwrite real vehicles or branches, even on repeated runs.
    await dataSource.transaction(async (manager) => {
      for (const branch of demoBranches) {
        await manager.createQueryBuilder()
          .insert()
          .into(Branch)
          .values({
            name: branch.name, address: null, latitude: branch.latitude,
            longitude: branch.longitude, isActive: true,
          })
          .orIgnore()
          .execute();
      }

      for (const vehicle of vehicles) {
        await manager.createQueryBuilder()
          .insert()
          .into(Vehicle)
          .values(vehicle)
          .orIgnore()
          .execute();
      }
    });
    console.info('Demo vehicles and branches ensured; existing rows were not changed.');
  } finally {
    await dataSource.destroy();
  }
}

void seedDemo().catch((error: unknown) => {
  console.error('Demo seed failed:', error);
  process.exitCode = 1;
});
