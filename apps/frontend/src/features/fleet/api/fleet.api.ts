import { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import {
  vehicleSchema,
  type FuelType,
  type Transmission,
  type Vehicle,
  type VehicleCategory,
  type VehicleStatus,
} from '../../../shared/api/types';

export interface UpdateFleetVehicleInput {
  readonly odometerKm?: number;
  readonly status?: VehicleStatus;
  readonly latitude?: number;
  readonly longitude?: number;
}

export interface CreateFleetVehicleInput {
  readonly make: string;
  readonly model: string;
  readonly category: VehicleCategory;
  readonly transmission: Transmission;
  readonly fuelType: FuelType;
  readonly seats: number;
  readonly dailyRate: number;
  readonly status: VehicleStatus;
  readonly odometerKm: number;
  readonly branchName: string;
  readonly latitude?: number;
  readonly longitude?: number;
}

export function getFleet(): Promise<Vehicle[]> {
  return apiFetch('/api/fleet', z.array(vehicleSchema));
}

export function createFleetVehicle(input: CreateFleetVehicleInput): Promise<Vehicle> {
  return apiFetch('/api/fleet', vehicleSchema, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateFleetVehicle(id: string, input: UpdateFleetVehicleInput): Promise<Vehicle> {
  return apiFetch(`/api/fleet/${encodeURIComponent(id)}`, vehicleSchema, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}
