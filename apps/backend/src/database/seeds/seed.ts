import dataSource from '../data-source';
import {
  FuelType,
  Transmission,
  Vehicle,
  VehicleCategory,
  VehicleStatus,
} from '../../modules/vehicles/entities/vehicle.entity';

const vehicles: ReadonlyArray<Partial<Vehicle>> = [
  {
    make: 'Skoda',
    model: 'Fabia',
    category: VehicleCategory.ECONOMY,
    transmission: Transmission.MANUAL,
    fuelType: FuelType.PETROL,
    seats: 5,
    dailyRate: 890,
    status: VehicleStatus.AVAILABLE,
    odometerKm: 42_180,
    branchName: 'Hradec Kralove',
    latitude: 50.2092,
    longitude: 15.8328,
  },
  {
    make: 'Skoda',
    model: 'Octavia',
    category: VehicleCategory.COMPACT,
    transmission: Transmission.AUTOMATIC,
    fuelType: FuelType.DIESEL,
    seats: 5,
    dailyRate: 1290,
    status: VehicleStatus.AVAILABLE,
    odometerKm: 76_540,
    branchName: 'Hradec Kralove',
    latitude: 50.2111,
    longitude: 15.8144,
  },
  {
    make: 'Toyota',
    model: 'RAV4',
    category: VehicleCategory.SUV,
    transmission: Transmission.AUTOMATIC,
    fuelType: FuelType.HYBRID,
    seats: 5,
    dailyRate: 1890,
    status: VehicleStatus.AVAILABLE,
    odometerKm: 31_920,
    branchName: 'Pardubice',
    latitude: 50.0343,
    longitude: 15.7812,
  },
  {
    make: 'Volkswagen',
    model: 'Transporter',
    category: VehicleCategory.VAN,
    transmission: Transmission.MANUAL,
    fuelType: FuelType.DIESEL,
    seats: 8,
    dailyRate: 2190,
    status: VehicleStatus.MAINTENANCE,
    odometerKm: 118_400,
    branchName: 'Pardubice',
    latitude: 50.0401,
    longitude: 15.7635,
  },
  {
    make: 'Tesla',
    model: 'Model 3',
    category: VehicleCategory.PREMIUM,
    transmission: Transmission.AUTOMATIC,
    fuelType: FuelType.ELECTRIC,
    seats: 5,
    dailyRate: 2490,
    status: VehicleStatus.AVAILABLE,
    odometerKm: 22_610,
    branchName: 'Praha',
    latitude: 50.0755,
    longitude: 14.4378,
  },
];

async function seed(): Promise<void> {
  await dataSource.initialize();
  const repository = dataSource.getRepository(Vehicle);

  if ((await repository.count()) === 0) {
    await repository.save(vehicles.map((vehicle) => repository.create(vehicle)));
  }

  await dataSource.destroy();
}

void seed();
