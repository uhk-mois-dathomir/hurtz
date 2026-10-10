import type {
  FuelType,
  Transmission,
  VehicleCategory,
  VehicleStatus,
} from '../entities/vehicle.entity';

export interface CreateFleetVehicleInput {
  readonly make: string;
  readonly model: string;
  readonly registrationPlate: string;
  readonly vin: string;
  readonly category: VehicleCategory;
  readonly transmission: Transmission;
  readonly fuelType: FuelType;
  readonly seats: number;
  readonly dailyRate: number;
  readonly includedKmPerDay?: number | null;
  readonly extraKmRate?: number;
  readonly lateReturnHourlyRate?: number;
  readonly depositAmount?: number;
  readonly currency: string;
  readonly status: VehicleStatus;
  readonly odometerKm: number;
  readonly branchName: string;
  readonly latitude: number | null;
  readonly longitude: number | null;
}
