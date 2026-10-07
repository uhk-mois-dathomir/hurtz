import { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import { vehicleSchema, type Vehicle, type VehicleStatus } from '../../../shared/api/types';

export interface UpdateFleetVehicleInput {
  readonly odometerKm?: number;
  readonly status?: VehicleStatus;
  readonly latitude?: number;
  readonly longitude?: number;
}

export function getFleet(): Promise<Vehicle[]> {
  return apiFetch('/api/fleet', z.array(vehicleSchema));
}

export function updateFleetVehicle(id: string, input: UpdateFleetVehicleInput): Promise<Vehicle> {
  return apiFetch(`/api/fleet/${encodeURIComponent(id)}`, vehicleSchema, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}
