import type { Branch } from '../../modules/branches/entities/branch.entity';
import type { VehicleImage } from '../../modules/vehicles/entities/vehicle-image.entity';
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
  | 'status'
  | 'isActive'
  | 'odometerKm'
  | 'branchId'
  | 'branchName'
  | 'latitude'
  | 'longitude'
>;

type DemoVehicleImage = Pick<VehicleImage, 'vehicleId' | 'url' | 'position' | 'description'>;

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
  readonly dailyRate?: number;
}

const weekdayHours = [1, 2, 3, 4, 5].map((dayOfWeek) => ({
  dayOfWeek,
  opensAt: '08:00',
  closesAt: '18:00',
}));
const weekendHours = [6, 7].map((dayOfWeek) => ({
  dayOfWeek,
  opensAt: '09:00',
  closesAt: '13:00',
}));
const openingHours = [...weekdayHours, ...weekendHours];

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
  {
    wmi: 'VF1',
    make: 'Renault',
    model: 'Clio 1.0 TCe',
    category: VehicleCategory.ECONOMY,
    transmission: Transmission.MANUAL,
    fuelType: FuelType.PETROL,
    seats: 5,
    odometerKm: 52600,
    branch: K,
    dailyRate: 830,
  },
  {
    wmi: 'SJN',
    make: 'Nissan',
    model: 'Leaf 40 kWh',
    category: VehicleCategory.COMPACT,
    transmission: Transmission.AUTOMATIC,
    fuelType: FuelType.ELECTRIC,
    seats: 5,
    odometerKm: 63200,
    branch: K,
    dailyRate: 1160,
  },
  {
    wmi: 'UU1',
    make: 'Dacia',
    model: 'Duster 1.5 dCi',
    category: VehicleCategory.SUV,
    transmission: Transmission.MANUAL,
    fuelType: FuelType.DIESEL,
    seats: 5,
    odometerKm: 89400,
    branch: K,
    dailyRate: 1450,
  },
  {
    wmi: 'JMZ',
    make: 'Mazda',
    model: 'MX-5 2.0 Skyactiv-G',
    category: VehicleCategory.PREMIUM,
    transmission: Transmission.MANUAL,
    fuelType: FuelType.PETROL,
    seats: 2,
    odometerKm: 47300,
    branch: K,
    dailyRate: 2560,
  },
  {
    wmi: 'ZFA',
    make: 'Fiat',
    model: '500 1.2 Rockstar',
    category: VehicleCategory.ECONOMY,
    transmission: Transmission.MANUAL,
    fuelType: FuelType.PETROL,
    seats: 4,
    odometerKm: 41900,
    branch: MP,
    dailyRate: 830,
  },
  {
    wmi: 'JHM',
    make: 'Honda',
    model: 'Jazz 1.5 e:HEV',
    category: VehicleCategory.ECONOMY,
    transmission: Transmission.AUTOMATIC,
    fuelType: FuelType.HYBRID,
    seats: 5,
    odometerKm: 38600,
    branch: MP,
    dailyRate: 900,
  },
  {
    wmi: 'TSM',
    make: 'Suzuki',
    model: 'Swift 1.2 SZ-L',
    category: VehicleCategory.ECONOMY,
    transmission: Transmission.MANUAL,
    fuelType: FuelType.PETROL,
    seats: 4,
    odometerKm: 72400,
    branch: MP,
    dailyRate: 690,
  },
  {
    wmi: '5YJ',
    make: 'Tesla',
    model: 'Model 3',
    category: VehicleCategory.PREMIUM,
    transmission: Transmission.AUTOMATIC,
    fuelType: FuelType.ELECTRIC,
    seats: 5,
    odometerKm: 21300,
    branch: MP,
    dailyRate: 2560,
  },
  {
    wmi: 'VF7',
    make: 'Citroën',
    model: 'Berlingo 1.6 BlueHDi Van',
    category: VehicleCategory.VAN,
    transmission: Transmission.MANUAL,
    fuelType: FuelType.DIESEL,
    seats: 3,
    odometerKm: 87500,
    branch: K,
    dailyRate: 1990,
  },
  {
    wmi: 'WDB',
    make: 'Mercedes-Benz',
    model: 'Sprinter 314 CDI Van',
    category: VehicleCategory.VAN,
    transmission: Transmission.MANUAL,
    fuelType: FuelType.DIESEL,
    seats: 3,
    odometerKm: 118400,
    branch: K,
    dailyRate: 2200,
  },
  {
    wmi: 'WV1',
    make: 'Volkswagen',
    model: 'Transporter T6.1 2.0 TDI Van',
    category: VehicleCategory.VAN,
    transmission: Transmission.MANUAL,
    fuelType: FuelType.DIESEL,
    seats: 3,
    odometerKm: 76800,
    branch: MP,
    dailyRate: 2130,
  },
  {
    wmi: 'WF0',
    make: 'Ford',
    model: 'Transit Custom 2.0 EcoBlue Van',
    category: VehicleCategory.VAN,
    transmission: Transmission.AUTOMATIC,
    fuelType: FuelType.DIESEL,
    seats: 3,
    odometerKm: 92400,
    branch: MP,
    dailyRate: 2200,
  },
];

const terms: Readonly<Record<VehicleCategory, Pick<DemoVehicle, 'dailyRate'>>> = {
  [E]: { dailyRate: 690 },
  [C]: { dailyRate: 950 },
  [S]: { dailyRate: 1450 },
  [V]: { dailyRate: 1990 },
  [P]: { dailyRate: 2490 },
};

export const DEMO_VEHICLES: readonly DemoVehicle[] = models.map((model, index) => {
  const { wmi, branch: branchKey, dailyRate, ...details } = model;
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
    dailyRate: dailyRate ?? rentalTerms.dailyRate + (index % 4) * 70,
    currency: 'CZK',
    status,
    isActive: status !== VehicleStatus.INACTIVE,
    branchId: branch.id,
    branchName: branch.name,
    latitude: branch.latitude,
    longitude: branch.longitude,
  };
});

// Exterior galleries per demo vehicle, in the same order as `models`.
// The images are hot-linked from Wikimedia Commons; `credit` carries the author and licence
// that the licence requires us to display next to the photo.
const photos: readonly (readonly (readonly [url: string, credit: string])[])[] = [
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/3/35/0_Skoda_Fabia_III_1.jpg/1280px-0_Skoda_Fabia_III_1.jpg',
      'Benespit (CC BY-SA 4.0)',
    ],
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/e/e6/0_Skoda_Fabia_III_2.jpg/1280px-0_Skoda_Fabia_III_2.jpg',
      'Benespit (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/8/83/2019_Skoda_Scala_SE_TDi_1.6_Front.jpg/1280px-2019_Skoda_Scala_SE_TDi_1.6_Front.jpg',
      'Vauxford (CC BY-SA 4.0)',
    ],
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/8/83/2019_Skoda_Scala_SE_TDi_1.6_Rear.jpg/1280px-2019_Skoda_Scala_SE_TDi_1.6_Rear.jpg',
      'Vauxford (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/9/9b/Skoda_Octavia_IV_liftback.jpg/1280px-Skoda_Octavia_IV_liftback.jpg',
      'Mike-fiesta (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/4/40/%C5%A0koda_Superb_III_02.12.17_JM.jpg/1280px-%C5%A0koda_Superb_III_02.12.17_JM.jpg',
      'Johannes Maximilian (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/e/e6/Skoda_Kamiq_%282019%29_Monte_Carlo_1X7A6165.jpg/1280px-Skoda_Kamiq_%282019%29_Monte_Carlo_1X7A6165.jpg',
      'Alexander Migl (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/0/0d/2018_Skoda_Karoq_SE_L_TDi_S-A_1.6_Front.jpg/1280px-2018_Skoda_Karoq_SE_L_TDi_S-A_1.6_Front.jpg',
      'Vauxford (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/c/ce/White_%C5%A0koda_Kodiaq_three-quarter_front_view.jpg/1280px-White_%C5%A0koda_Kodiaq_three-quarter_front_view.jpg',
      'Renée Kools (CC BY 4.0)',
    ],
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/1/1d/White_%C5%A0koda_Kodiaq_side_view.jpg/1280px-White_%C5%A0koda_Kodiaq_side_view.jpg',
      'Renée Kools (CC BY 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/1/13/Volkswagen_Polo_VI_Flash_Red_%281%29.jpg/1280px-Volkswagen_Polo_VI_Flash_Red_%281%29.jpg',
      'Damian B Oh (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ae/Volkswagen_Golf_VIII_1X7A0353.jpg/1280px-Volkswagen_Golf_VIII_1X7A0353.jpg',
      'Alexander Migl (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/8/88/Volkswagen_Passat_%28B8%29_%E2%80%93_front_view_%282017%29.jpg/1280px-Volkswagen_Passat_%28B8%29_%E2%80%93_front_view_%282017%29.jpg',
      'Acgskup (CC BY 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/6/62/2018_Volkswagen_T-Roc_Front_%282%29.jpg/1280px-2018_Volkswagen_T-Roc_Front_%282%29.jpg',
      'Vauxford (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/f/ff/Toyota_Yaris_Hybrid_%28XP210%29_1X7A0354.jpg/1280px-Toyota_Yaris_Hybrid_%28XP210%29_1X7A0354.jpg',
      'Alexander Migl (CC BY-SA 4.0)',
    ],
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c3/Toyota_Yaris_Hybrid_%28XP210%29_1X7A0353.jpg/1280px-Toyota_Yaris_Hybrid_%28XP210%29_1X7A0353.jpg',
      'Alexander Migl (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7b/2019_Toyota_Corolla_Hybrid_Saloon.jpg/1280px-2019_Toyota_Corolla_Hybrid_Saloon.jpg',
      'Vauxford (CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/6/60/RAV4_Hybrid_CRI_01_2022_3454.jpg/1280px-RAV4_Hybrid_CRI_01_2022_3454.jpg',
      'Mariordo (Mario Roberto Durán Ortiz) (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/3/30/2024_Hyundai_i30_%28PD%29_DSC_8545.jpg/1280px-2024_Hyundai_i30_%28PD%29_DSC_8545.jpg',
      'Alexander Migl (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/4/4f/2023_Kia_Ceed_Hatchback_1.5_T-GDi_GT_Line_S_%28Front%29.jpg/1280px-2023_Kia_Ceed_Hatchback_1.5_T-GDi_GT_Line_S_%28Front%29.jpg',
      'MoCars (CC0)',
    ],
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/f/f0/2023_Kia_Ceed_Hatchback_1.5_T-GDi_GT_Line_S_%28Rear%29.jpg/1280px-2023_Kia_Ceed_Hatchback_1.5_T-GDi_GT_Line_S_%28Rear%29.jpg',
      'MoCars (CC0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/8/8d/Renault_Trafic_Combi_%28III%29_%E2%80%93_f_29062016.jpg/1280px-Renault_Trafic_Combi_%28III%29_%E2%80%93_f_29062016.jpg',
      '© M 93 (CC BY-SA 3.0 de)',
    ],
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/7/7e/Renault_Trafic_Combi_%28III%29_%E2%80%93_h_29062016.jpg/1280px-Renault_Trafic_Combi_%28III%29_%E2%80%93_h_29062016.jpg',
      '© M 93 (CC BY-SA 3.0 de)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/7/7a/Skoda_Fabia_Combi_1.2_TSI_Style_%28III%29_%E2%80%93_Frontansicht%2C_3._April_2015%2C_D%C3%BCsseldorf.jpg/1280px-Skoda_Fabia_Combi_1.2_TSI_Style_%28III%29_%E2%80%93_Frontansicht%2C_3._April_2015%2C_D%C3%BCsseldorf.jpg',
      'M 93 (CC BY-SA 3.0 de)',
    ],
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/9/9e/Skoda_Fabia_Combi_1.2_TSI_Style_%28III%29_%E2%80%93_Heckansicht%2C_3._April_2015%2C_D%C3%BCsseldorf.jpg/1280px-Skoda_Fabia_Combi_1.2_TSI_Style_%28III%29_%E2%80%93_Heckansicht%2C_3._April_2015%2C_D%C3%BCsseldorf.jpg',
      'M 93 (CC BY-SA 3.0 de)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/d/d0/Skoda_Octavia_IV_Combi_IMG_3538.jpg/1280px-Skoda_Octavia_IV_Combi_IMG_3538.jpg',
      'Alexander Migl (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/4/47/%C5%A0koda_Enyaq_-_front_view_03.jpg/1280px-%C5%A0koda_Enyaq_-_front_view_03.jpg',
      'Ssu (CC BY-SA 4.0)',
    ],
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a3/%C5%A0koda_Enyaq_-_rear_view_02.jpg/1280px-%C5%A0koda_Enyaq_-_rear_view_02.jpg',
      'Ssu (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/2/22/2020_Volkswagen_ID.3_1st_Front.jpg/1280px-2020_Volkswagen_ID.3_1st_Front.jpg',
      'Vauxford (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/0/02/2020_Volkswagen_ID.4_Pro_%28Netherlands%29_front_view.jpg/1280px-2020_Volkswagen_ID.4_Pro_%28Netherlands%29_front_view.jpg',
      'Dennis Elzinga (CC BY 2.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/7/72/Volkswagen_Tiguan_III_IMG_8388.jpg/1280px-Volkswagen_Tiguan_III_IMG_8388.jpg',
      'Alexander-93 (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a2/Toyota_Aygo_X_1X7A0063.jpg/1280px-Toyota_Aygo_X_1X7A0063.jpg',
      'Alexander Migl (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/Toyota_C-HR_Hybrid_%28AX20%29_DSC_7239.jpg/1280px-Toyota_C-HR_Hybrid_%28AX20%29_DSC_7239.jpg',
      'Alexander Migl (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/5/53/Hyundai_Tucson_%28NX4%2C_SWB%29_PHEV_1X7A1858.jpg/1280px-Hyundai_Tucson_%28NX4%2C_SWB%29_PHEV_1X7A1858.jpg',
      'Alexander-93 (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/79/Hyundai_Kona_Electric_%28SX2%29_1X7A0862.jpg/1280px-Hyundai_Kona_Electric_%28SX2%29_1X7A0862.jpg',
      'Alexander-93 (CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c5/Kia_Sportage_%28NQ5%3B_2021%29.jpg/1280px-Kia_Sportage_%28NQ5%3B_2021%29.jpg',
      'Jakub CA (CC BY 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/1/12/Kia_Ceed_Sportswagon_1.5_T-GDI_48V_DCT_Ultimate_Edition_%28III%2C_Facelift%29_%E2%80%93_f_07062026.jpg/1280px-Kia_Ceed_Sportswagon_1.5_T-GDI_48V_DCT_Ultimate_Edition_%28III%2C_Facelift%29_%E2%80%93_f_07062026.jpg',
      '© M 93 (CC BY-SA 3.0 de)',
    ],
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/9/92/Kia_Ceed_Sportswagon_1.5_T-GDI_48V_DCT_Ultimate_Edition_%28III%2C_Facelift%29_%E2%80%93_h_07062026.jpg/1280px-Kia_Ceed_Sportswagon_1.5_T-GDI_48V_DCT_Ultimate_Edition_%28III%2C_Facelift%29_%E2%80%93_h_07062026.jpg',
      '© M 93 (CC BY-SA 3.0 de)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/6/6e/BMW_G20_%282022%29_1X7A6120.jpg/1280px-BMW_G20_%282022%29_1X7A6120.jpg',
      'Alexander Migl (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/b/be/Mercedes-Benz_W206_IMG_6380.jpg/1280px-Mercedes-Benz_W206_IMG_6380.jpg',
      'Alexander Migl (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/0/02/Ford_Tourneo_Custom_%282023%29_Autofr%C3%BChling_Ulm_IMG_9354.jpg/1280px-Ford_Tourneo_Custom_%282023%29_Autofr%C3%BChling_Ulm_IMG_9354.jpg',
      'Alexander-93 (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/9/9b/2022_-_Peugeot_308_III_%28C%29_-_196.jpg/1280px-2022_-_Peugeot_308_III_%28C%29_-_196.jpg',
      'A.BourgeoisP (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/4/45/Peugeot_2008_II_001.jpg/1280px-Peugeot_2008_II_001.jpg',
      'Jengtingchen (CC BY-SA 4.0)',
    ],
    [
      'https://upload.wikimedia.org/wikipedia/commons/thumb/b/bc/Peugeot_2008_II_002.jpg/1280px-Peugeot_2008_II_002.jpg',
      'Jengtingchen (CC BY-SA 4.0)',
    ],
  ],
  [
    [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f0/2019_Renault_Clio_Iconic_TCE_1.0_Front.jpg/1280px-2019_Renault_Clio_Iconic_TCE_1.0_Front.jpg',
      'Vauxford (CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/)',
    ],
  ],
  [
    [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/9/91/2018_Nissan_Leaf_2.Zero_Front.jpg/1280px-2018_Nissan_Leaf_2.Zero_Front.jpg',
      'Vauxford (CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/)',
    ],
    [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/da/2018_Nissan_Leaf_2.Zero_Rear.jpg/1280px-2018_Nissan_Leaf_2.Zero_Rear.jpg',
      'Vauxford (CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/)',
    ],
  ],
  [
    [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/dd/2017_Dacia_Duster_Ambiance_DCi_4X2_1.5_Front.jpg/1280px-2017_Dacia_Duster_Ambiance_DCi_4X2_1.5_Front.jpg',
      'Vauxford (CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/)',
    ],
  ],
  [
    [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c3/Mazda_MX-5_2.0_Skyactiv_G-160_%282019%29_%2853334142004%29.jpg/1280px-Mazda_MX-5_2.0_Skyactiv_G-160_%282019%29_%2853334142004%29.jpg',
      'Charles (CC BY 2.0, https://creativecommons.org/licenses/by/2.0/)',
    ],
  ],
  [
    [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/17/2019_FIAT_500_Rockstar_-_1242cc_1.2_%2869PS%29_Petrol_-_White_-_06-2024%2C_Front.jpg/1280px-2019_FIAT_500_Rockstar_-_1242cc_1.2_%2869PS%29_Petrol_-_White_-_06-2024%2C_Front.jpg',
      'Harvey Bold (CC BY 4.0, https://creativecommons.org/licenses/by/4.0/)',
    ],
  ],
  [
    [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c1/2020_Honda_Jazz_SE_i-MMD_CVT_1.5_Front.jpg/1280px-2020_Honda_Jazz_SE_i-MMD_CVT_1.5_Front.jpg',
      'Vauxford (CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/)',
    ],
  ],
  [
    [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e5/2017_Suzuki_Swift_SZ-L_1.2_Front.jpg/1280px-2017_Suzuki_Swift_SZ-L_1.2_Front.jpg',
      'Vauxford (CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/)',
    ],
  ],
  [
    [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/5/5f/2024_Tesla_Model_3.jpg/1280px-2024_Tesla_Model_3.jpg',
      'Lcaa9 (CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/)',
    ],
  ],
  [
    [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/7/7f/2019_Citroen_Berlingo_1000_Enterprise_BlueHDi_1.6_Front.jpg/1280px-2019_Citroen_Berlingo_1000_Enterprise_BlueHDi_1.6_Front.jpg',
      'Vauxford (CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/)',
    ],
  ],
  [
    [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b1/2018_Mercedes-Benz_Sprinter_314_CDi_2.1_Front.jpg/1280px-2018_Mercedes-Benz_Sprinter_314_CDi_2.1_Front.jpg',
      'Vauxford (CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/)',
    ],
  ],
  [
    [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/0/0e/2020_Volkswagen_Transporter_6.1_Highline_T28_TDi_2.0_Front.jpg/1280px-2020_Volkswagen_Transporter_6.1_Highline_T28_TDi_2.0_Front.jpg',
      'Vauxford (CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/)',
    ],
  ],
  [
    [
      'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d5/Ford_Transit_Custom_2.0_TDCi_%282020%29_%2852097236339%29.jpg/1280px-Ford_Transit_Custom_2.0_TDCi_%282020%29_%2852097236339%29.jpg',
      'Charles (CC BY 2.0, https://creativecommons.org/licenses/by/2.0/)',
    ],
  ],
];

// Slots 1–34 include FixDemoFleetPhotos corrections; slots 35–46 match ExpandDemoFleet.
// Deployment migrations retain their original data; new installations use these fixtures.
export const DEMO_VEHICLE_IMAGES: readonly DemoVehicleImage[] = DEMO_VEHICLES.flatMap(
  (vehicle, index) =>
    (photos[index] ?? []).map(([url, credit], position) => ({
      vehicleId: vehicle.id,
      url,
      position,
      description:
        vehicle.make + ' ' + vehicle.model + ' – photo by ' + credit + ', Wikimedia Commons',
    })),
);
