import { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import {
  PublicVehicleImagesControllerListResponse,
  VehiclesControllerSummaryResponse,
} from '../../../shared/api/generated/hurtz.zod';
import {
  availabilityPageSchema,
  branchSchema,
  vehicleSchema,
  type Branch,
  type FuelType,
  type Page,
  type Transmission,
  type Vehicle,
  type VehicleListItem,
  type VehicleCategory,
} from '../../../shared/api/types';

export interface AvailabilityFilters {
  readonly startAt: string;
  readonly endAt: string;
  readonly page?: number;
  readonly limit?: number;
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
): Promise<Page<VehicleListItem>> {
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
  if (filters.page !== undefined) {
    params.set('page', String(filters.page));
  }
  if (filters.limit !== undefined) {
    params.set('limit', String(filters.limit));
  }

  return apiFetch(`/api/reservations/availability?${params.toString()}`, availabilityPageSchema);
}

export function getVehicle(id: string): Promise<Vehicle> {
  return apiFetch(`/api/vehicles/${encodeURIComponent(id)}`, vehicleSchema);
}

export function getPublicVehicleImages(id: string) {
  return apiFetch(
    `/api/vehicles/${encodeURIComponent(id)}/images`,
    PublicVehicleImagesControllerListResponse,
  );
}

export function getBranches(): Promise<string[]> {
  return apiFetch('/api/vehicles/branches', z.array(z.string().min(1)));
}

export function getBranchDetails(): Promise<Branch[]> {
  return apiFetch('/api/branches', z.array(branchSchema));
}

export function getCatalogueSummary() {
  return apiFetch('/api/vehicles/summary', VehiclesControllerSummaryResponse);
}
