import { environmentSchema } from '../../config/environment.schema';
import { User, UserRole } from '../../modules/auth/entities/user.entity';
import { Branch } from '../../modules/branches/entities/branch.entity';
import { hashPassword } from '../../modules/auth/security/password-hash';
import dataSource from '../data-source';
import {
  FuelType,
  Transmission,
  Vehicle,
  VehicleCategory,
  VehicleStatus,
} from '../../modules/vehicles/entities/vehicle.entity';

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

async function seedBranches(): Promise<void> {
  const repository = dataSource.getRepository(Branch);

  for (const branch of demoBranches) {
    const existing = await repository.findOne({ where: { name: branch.name } });
    if (existing === null) {
      await repository.save(
        repository.create({
          name: branch.name,
          address: null,
          latitude: branch.latitude,
          longitude: branch.longitude,
          isActive: true,
        }),
      );
      continue;
    }

    // Fill missing demo coordinates without replacing locations edited by an admin.
    if (existing.latitude === null || existing.longitude === null) {
      existing.latitude ??= branch.latitude;
      existing.longitude ??= branch.longitude;
      await repository.save(existing);
    }
  }
}

async function seedAdmin(): Promise<void> {
  const email = environment.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const password = environment.SEED_ADMIN_PASSWORD;

  if (email === undefined && password === undefined) {
    return;
  }
  if (email === undefined || password === undefined) {
    throw new Error(
      'SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD must be configured together',
    );
  }

  const repository = dataSource.getRepository(User);
  const existing = await repository.findOne({ where: { email } });

  if (existing !== null) {
    if (existing.role !== UserRole.ADMIN) {
      throw new Error(
        'SEED_ADMIN_EMAIL belongs to an existing non-admin account',
      );
    }
    return;
  }

  const user = repository.create({
    fullName: environment.SEED_ADMIN_FULL_NAME.trim(),
    email,
    passwordHash: await hashPassword(password),
    role: UserRole.ADMIN,
    isActive: true,
  });
  await repository.save(user);
}

async function seed(): Promise<void> {
  await dataSource.initialize();

  try {
    await seedBranches();

    const vehicleRepository = dataSource.getRepository(Vehicle);

    if ((await vehicleRepository.count()) === 0) {
      await vehicleRepository.save(
        vehicles.map((vehicle) => vehicleRepository.create(vehicle)),
      );
    }

    await seedAdmin();
  } finally {
    await dataSource.destroy();
  }
}

void seed();
