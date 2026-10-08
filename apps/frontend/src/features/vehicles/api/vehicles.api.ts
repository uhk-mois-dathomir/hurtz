import { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import {
  vehicleSchema,
  branchSchema,
  type FuelType,
  type Transmission,
  type Vehicle,
  type VehicleCategory,
} from '../../../shared/api/types';

export interface AvailabilityFilters {
  readonly startAt: string;
  readonly endAt: string;
  readonly query?: string;
  readonly category?: VehicleCategory;
  readonly transmission?: Transmission;
  readonly fuelType?: FuelType;
  readonly seats?: number;
  readonly maxDailyRate?: number;
  readonly branch?: string;
}

export async function searchAvailableVehicles(
  filters: AvailabilityFilters,
): Promise<Vehicle[]> {
  const params = new URLSearchParams({
    startAt: filters.startAt,
    endAt: filters.endAt,
  });

  if (filters.query !== undefined && filters.query !== '') {
    params.set('query', filters.query);
  }
  if (filters.category !== undefined) {
    params.set('category', filters.category);
  }
  if (filters.transmission !== undefined) {
    params.set('transmission', filters.transmission);
  }
  if (filters.fuelType !== undefined) {
    params.set('fuelType', filters.fuelType);
  }
  if (filters.seats !== undefined) {
    params.set('seats', String(filters.seats));
  }
  if (filters.maxDailyRate !== undefined) {
    params.set('maxDailyRate', String(filters.maxDailyRate));
  }
  if (filters.branch !== undefined && filters.branch !== '') {
    params.set('branch', filters.branch);
  }

  return apiFetch(
    `/api/reservations/availability?${params.toString()}`,
    z.array(vehicleSchema),
  );
}

export function getVehicle(id: string): Promise<Vehicle> {
  return apiFetch(`/api/vehicles/${encodeURIComponent(id)}`, vehicleSchema);
}

export function getBranches(): Promise<string[]> {
  return apiFetch('/api/vehicles/branches', z.array(z.string().min(1)));
}

export function getBranchDetails() {
  return apiFetch('/api/branches', z.array(branchSchema));
}
