import { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import {
  fleetVehicleSchema,
  type FleetVehicle,
  type FuelType,
  type Transmission,
  type VehicleCategory,
  type VehicleStatus,
} from '../../../shared/api/types';

export interface UpdateFleetVehicleInput {
  readonly make?: string;
  readonly model?: string;
  readonly registrationPlate?: string;
  readonly category?: VehicleCategory;
  readonly transmission?: Transmission;
  readonly fuelType?: FuelType;
  readonly seats?: number;
  readonly dailyRate?: number;
  readonly branchName?: string;
  readonly odometerKm?: number;
  readonly status?: VehicleStatus;
  readonly latitude?: number;
  readonly longitude?: number;
}

export interface CreateFleetVehicleInput {
  readonly make: string;
  readonly model: string;
  readonly registrationPlate: string;
  readonly category: VehicleCategory;
  readonly transmission: Transmission;
  readonly fuelType: FuelType;
  readonly seats: number;
  readonly dailyRate: number;
  readonly currency: string;
  readonly status: VehicleStatus;
  readonly odometerKm: number;
  readonly branchName: string;
  readonly latitude?: number;
  readonly longitude?: number;
}

export function getFleet(): Promise<FleetVehicle[]> {
  return apiFetch('/api/fleet', z.array(fleetVehicleSchema));
}

export function createFleetVehicle(input: CreateFleetVehicleInput): Promise<FleetVehicle> {
  return apiFetch('/api/fleet', fleetVehicleSchema, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateFleetVehicle(id: string, input: UpdateFleetVehicleInput): Promise<FleetVehicle> {
  return apiFetch('/api/fleet/' + encodeURIComponent(id), fleetVehicleSchema, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}
