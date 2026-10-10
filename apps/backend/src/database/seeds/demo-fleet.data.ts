import type { Branch } from '../../modules/branches/entities/branch.entity';
import type { Vehicle } from '../../modules/vehicles/entities/vehicle.entity';
import {
  FuelType,
  Transmission,
  VehicleCategory,
  VehicleStatus,
} from '../../modules/vehicles/entities/vehicle.entity';

type BranchKey = 'kukleny' | 'moravskePredmesti';

type DemoBranch = Pick<
  Branch,
  'id' | 'name' | 'address' | 'latitude' | 'longitude' | 'timeZone' | 'openingHours' | 'isActive'
>;

type DemoVehicle = Pick<
  Vehicle,
  | 'id'
  | 'make'
  | 'model'
  | 'registrationPlate'
  | 'vin'
  | 'category'
  | 'transmission'
  | 'fuelType'
  | 'seats'
  | 'dailyRate'
  | 'currency'
  | 'depositAmount'
  | 'includedKmPerDay'
  | 'extraKmRate'
  | 'lateReturnHourlyRate'
  | 'status'
  | 'isActive'
  | 'odometerKm'
  | 'branchId'
  | 'branchName'
  | 'latitude'
  | 'longitude'
>;

interface DemoVehicleModel {
  readonly wmi: string;
  readonly make: string;
  readonly model: string;
  readonly category: VehicleCategory;
  readonly transmission: Transmission;
  readonly fuelType: FuelType;
  readonly seats: number;
  readonly odometerKm: number;
  readonly branch: BranchKey;
  readonly status?: VehicleStatus;
}

const weekdayHours = [1, 2, 3, 4, 5].map((dayOfWeek) => ({
  dayOfWeek,
  opensAt: '08:00',
  closesAt: '18:00',
}));
const openingHours = [...weekdayHours, { dayOfWeek: 6, opensAt: '09:00', closesAt: '13:00' }];

// These are fictional Hurtz locations near actual streets, not operating rental offices.
// Coordinates are approximate demo map positions, not verified parking bays.
export const DEMO_BRANCHES: Readonly<Record<BranchKey, DemoBranch>> = {
  kukleny: {
    id: 'be1378c2-82cc-413b-9430-000000000001',
    name: 'Hurtz – Kukleny',
    address: 'Pražská třída, Kukleny, 500 04 Hradec Králové (demo)',
    latitude: 50.2069,
    longitude: 15.79735,
    timeZone: 'Europe/Prague',
    openingHours,
    isActive: true,
  },
  moravskePredmesti: {
    id: 'be1378c2-82cc-413b-9430-000000000002',
    name: 'Hurtz – Moravské Předměstí',
    address: 'Milady Horákové, Moravské Předměstí, 500 06 Hradec Králové (demo)',
    latitude: 50.186,
    longitude: 15.846,
    timeZone: 'Europe/Prague',
    openingHours,
    isActive: true,
  },
};

const E = VehicleCategory.ECONOMY;
const C = VehicleCategory.COMPACT;
const S = VehicleCategory.SUV;
const V = VehicleCategory.VAN;
const P = VehicleCategory.PREMIUM;
const M = Transmission.MANUAL;
const A = Transmission.AUTOMATIC;
const B = FuelType.PETROL;
const D = FuelType.DIESEL;
const H = FuelType.HYBRID;
const EL = FuelType.ELECTRIC;
const K: BranchKey = 'kukleny';
const MP: BranchKey = 'moravskePredmesti';

// Field order: manufacturer WMI, make, model, category, gearbox, fuel, seats,
// odometer (km), branch and optional operational status.
const models: readonly DemoVehicleModel[] = [
  {
    wmi: 'TMB',
    make: 'Škoda',
    model: 'Fabia',
    category: E,
    transmission: M,
    fuelType: B,
    seats: 5,
    odometerKm: 23400,
    branch: K,
  },
  {
    wmi: 'TMB',
    make: 'Škoda',
    model: 'Scala',
    category: C,
    transmission: M,
    fuelType: B,
    seats: 5,
    odometerKm: 31900,
    branch: K,
  },
  {
    wmi: 'TMB',
    make: 'Škoda',
    model: 'Octavia',
    category: C,
    transmission: A,
    fuelType: D,
    seats: 5,
    odometerKm: 52700,
    branch: K,
  },
  {
    wmi: 'TMB',
    make: 'Škoda',
    model: 'Superb',
    category: P,
    transmission: A,
    fuelType: D,
    seats: 5,
    odometerKm: 62400,
    branch: K,
  },
  {
    wmi: 'TMB',
    make: 'Škoda',
    model: 'Kamiq',
    category: S,
    transmission: M,
    fuelType: B,
    seats: 5,
    odometerKm: 15300,
    branch: K,
  },
  {
    wmi: 'TMB',
    make: 'Škoda',
    model: 'Karoq',
    category: S,
    transmission: A,
    fuelType: D,
    seats: 5,
    odometerKm: 44700,
    branch: K,
  },
  {
    wmi: 'TMB',
    make: 'Škoda',
    model: 'Kodiaq',
    category: S,
    transmission: A,
    fuelType: D,
    seats: 7,
    odometerKm: 68300,
    branch: K,
  },
  {
    wmi: 'WVW',
    make: 'Volkswagen',
    model: 'Polo',
    category: E,
    transmission: M,
    fuelType: B,
    seats: 5,
    odometerKm: 27000,
    branch: K,
  },
  {
    wmi: 'WVW',
    make: 'Volkswagen',
    model: 'Golf',
    category: C,
    transmission: A,
    fuelType: B,
    seats: 5,
    odometerKm: 39800,
    branch: K,
  },
  {
    wmi: 'WVW',
    make: 'Volkswagen',
    model: 'Passat',
    category: P,
    transmission: A,
    fuelType: D,
    seats: 5,
    odometerKm: 74800,
    branch: K,
  },
  {
    wmi: 'WVW',
    make: 'Volkswagen',
    model: 'T-Roc',
    category: S,
    transmission: A,
    fuelType: B,
    seats: 5,
    odometerKm: 33200,
    branch: K,
  },
  {
    wmi: 'JTD',
    make: 'Toyota',
    model: 'Yaris',
    category: E,
    transmission: A,
    fuelType: H,
    seats: 5,
    odometerKm: 18500,
    branch: K,
  },
  {
    wmi: 'JTD',
    make: 'Toyota',
    model: 'Corolla',
    category: C,
    transmission: A,
    fuelType: H,
    seats: 5,
    odometerKm: 41700,
    branch: K,
  },
  {
    wmi: 'JTM',
    make: 'Toyota',
    model: 'RAV4',
    category: S,
    transmission: A,
    fuelType: H,
    seats: 5,
    odometerKm: 59400,
    branch: K,
  },
  {
    wmi: 'KMH',
    make: 'Hyundai',
    model: 'i30',
    category: C,
    transmission: M,
    fuelType: B,
    seats: 5,
    odometerKm: 48600,
    branch: K,
  },
  {
    wmi: 'KNA',
    make: 'Kia',
    model: 'Ceed',
    category: C,
    transmission: M,
    fuelType: B,
    seats: 5,
    odometerKm: 81200,
    branch: K,
    status: VehicleStatus.MAINTENANCE,
  },
  {
    wmi: 'VF1',
    make: 'Renault',
    model: 'Trafic',
    category: V,
    transmission: M,
    fuelType: D,
    seats: 9,
    odometerKm: 137400,
    branch: K,
    status: VehicleStatus.INACTIVE,
  },
  {
    wmi: 'TMB',
    make: 'Škoda',
    model: 'Fabia Combi',
    category: E,
    transmission: M,
    fuelType: B,
    seats: 5,
    odometerKm: 37100,
    branch: MP,
  },
  {
    wmi: 'TMB',
    make: 'Škoda',
    model: 'Octavia Combi',
    category: C,
    transmission: A,
    fuelType: D,
    seats: 5,
    odometerKm: 55600,
    branch: MP,
  },
  {
    wmi: 'TMB',
    make: 'Škoda',
    model: 'Enyaq',
    category: S,
    transmission: A,
    fuelType: EL,
    seats: 5,
    odometerKm: 24600,
    branch: MP,
  },
  {
    wmi: 'WVW',
    make: 'Volkswagen',
    model: 'ID.3',
    category: C,
    transmission: A,
    fuelType: EL,
    seats: 5,
    odometerKm: 18400,
    branch: MP,
  },
  {
    wmi: 'WVW',
    make: 'Volkswagen',
    model: 'ID.4',
    category: S,
    transmission: A,
    fuelType: EL,
    seats: 5,
    odometerKm: 31200,
    branch: MP,
  },
  {
    wmi: 'WVW',
    make: 'Volkswagen',
    model: 'Tiguan',
    category: S,
    transmission: A,
    fuelType: D,
    seats: 5,
    odometerKm: 60800,
    branch: MP,
  },
  {
    wmi: 'JTD',
    make: 'Toyota',
    model: 'Aygo X',
    category: E,
    transmission: M,
    fuelType: B,
    seats: 4,
    odometerKm: 13200,
    branch: MP,
  },
  {
    wmi: 'JTD',
    make: 'Toyota',
    model: 'C-HR',
    category: S,
    transmission: A,
    fuelType: H,
    seats: 5,
    odometerKm: 29700,
    branch: MP,
  },
  {
    wmi: 'KMH',
    make: 'Hyundai',
    model: 'Tucson',
    category: S,
    transmission: A,
    fuelType: H,
    seats: 5,
    odometerKm: 52400,
    branch: MP,
  },
  {
    wmi: 'KMH',
    make: 'Hyundai',
    model: 'Kona',
    category: S,
    transmission: A,
    fuelType: EL,
    seats: 5,
    odometerKm: 20100,
    branch: MP,
  },
  {
    wmi: 'KNA',
    make: 'Kia',
    model: 'Sportage',
    category: S,
    transmission: A,
    fuelType: H,
    seats: 5,
    odometerKm: 33700,
    branch: MP,
  },
  {
    wmi: 'KNA',
    make: 'Kia',
    model: 'Ceed SW',
    category: C,
    transmission: M,
    fuelType: B,
    seats: 5,
    odometerKm: 44200,
    branch: MP,
  },
  {
    wmi: 'WBA',
    make: 'BMW',
    model: '320d',
    category: P,
    transmission: A,
    fuelType: D,
    seats: 5,
    odometerKm: 63800,
    branch: MP,
  },
  {
    wmi: 'WDD',
    make: 'Mercedes-Benz',
    model: 'C 200',
    category: P,
    transmission: A,
    fuelType: B,
    seats: 5,
    odometerKm: 45700,
    branch: MP,
  },
  {
    wmi: 'WF0',
    make: 'Ford',
    model: 'Tourneo Custom',
    category: V,
    transmission: A,
    fuelType: D,
    seats: 8,
    odometerKm: 105200,
    branch: MP,
    status: VehicleStatus.MAINTENANCE,
  },
  {
    wmi: 'VF3',
    make: 'Peugeot',
    model: '308',
    category: C,
    transmission: A,
    fuelType: B,
    seats: 5,
    odometerKm: 99700,
    branch: MP,
    status: VehicleStatus.INACTIVE,
  },
  {
    wmi: 'VF3',
    make: 'Peugeot',
    model: '2008',
    category: S,
    transmission: M,
    fuelType: B,
    seats: 5,
    odometerKm: 25100,
    branch: MP,
  },
];

const terms: Readonly<
  Record<
    VehicleCategory,
    Pick<
      DemoVehicle,
      'dailyRate' | 'depositAmount' | 'includedKmPerDay' | 'extraKmRate' | 'lateReturnHourlyRate'
    >
  >
> = {
  [E]: {
    dailyRate: 690,
    depositAmount: 5000,
    includedKmPerDay: 200,
    extraKmRate: 4.5,
    lateReturnHourlyRate: 200,
  },
  [C]: {
    dailyRate: 950,
    depositAmount: 7000,
    includedKmPerDay: 250,
    extraKmRate: 5.5,
    lateReturnHourlyRate: 250,
  },
  [S]: {
    dailyRate: 1450,
    depositAmount: 10000,
    includedKmPerDay: 300,
    extraKmRate: 7,
    lateReturnHourlyRate: 350,
  },
  [V]: {
    dailyRate: 1990,
    depositAmount: 15000,
    includedKmPerDay: 350,
    extraKmRate: 9,
    lateReturnHourlyRate: 450,
  },
  [P]: {
    dailyRate: 2490,
    depositAmount: 20000,
    includedKmPerDay: 300,
    extraKmRate: 11,
    lateReturnHourlyRate: 550,
  },
};

export const DEMO_VEHICLES: readonly DemoVehicle[] = models.map((model, index) => {
  const { wmi, branch: branchKey, ...details } = model;
  const branch = DEMO_BRANCHES[branchKey];
  const status = model.status ?? VehicleStatus.AVAILABLE;
  const rentalTerms = terms[model.category];

  return {
    ...details,
    ...rentalTerms,
    id: 'c1b88374-398a-4d98-afe2-' + String(index + 1).padStart(12, '0'),
    // Fictional identifiers conform to the format constraints, but are not real vehicle identities.
    vin: wmi + '26HRTZ' + String(index + 1).padStart(8, '0'),
    registrationPlate: '1H0 ' + String(index + 101).padStart(4, '0'),
    dailyRate: rentalTerms.dailyRate + (index % 4) * 70,
    currency: 'CZK',
    status,
    isActive: status !== VehicleStatus.INACTIVE,
    branchId: branch.id,
    branchName: branch.name,
    latitude: branch.latitude,
    longitude: branch.longitude,
  };
});
