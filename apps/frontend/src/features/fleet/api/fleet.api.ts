import type { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import {
  FleetControllerHistoryResponse,
  FleetVehicleImagesControllerListResponse,
  FleetVehicleImagesControllerReplaceBody,
  VehicleServiceRecordsControllerCreateBody,
  VehicleServiceRecordsControllerListResponse,
} from '../../../shared/api/generated/hurtz.zod';
import {
  fleetPageSchema,
  fleetVehicleSchema,
  type FleetVehicle,
  type Page,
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

export interface FleetQuery {
  readonly page?: number;
  readonly limit?: number;
}

export function getFleet(query: FleetQuery = {}): Promise<Page<FleetVehicle>> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set('page', String(query.page));
  if (query.limit !== undefined) params.set('limit', String(query.limit));
  const suffix = params.size === 0 ? '' : `?${params.toString()}`;
  return apiFetch(`/api/fleet${suffix}`, fleetPageSchema);
}

export function createFleetVehicle(input: CreateFleetVehicleInput): Promise<FleetVehicle> {
  return apiFetch('/api/fleet', fleetVehicleSchema, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateFleetVehicle(
  id: string,
  input: UpdateFleetVehicleInput,
): Promise<FleetVehicle> {
  return apiFetch('/api/fleet/' + encodeURIComponent(id), fleetVehicleSchema, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export type VehicleEvent = z.infer<typeof FleetControllerHistoryResponse>['items'][number];
export type VehicleImage = z.infer<typeof FleetVehicleImagesControllerListResponse>[number];
export type ReplaceImagesInput = z.infer<typeof FleetVehicleImagesControllerReplaceBody>;
export type VehicleServiceRecord = z.infer<
  typeof VehicleServiceRecordsControllerListResponse
>['items'][number];
export type CreateServiceRecordInput = z.infer<typeof VehicleServiceRecordsControllerCreateBody>;

export function getFleetVehicle(id: string): Promise<FleetVehicle> {
  return apiFetch('/api/fleet/' + encodeURIComponent(id), fleetVehicleSchema);
}

export function getVehicleHistory(id: string, query: FleetQuery = {}): Promise<Page<VehicleEvent>> {
  const params = new URLSearchParams({
    page: String(query.page ?? 1),
    limit: String(query.limit ?? 50),
  });
  return apiFetch(
    `/api/fleet/${encodeURIComponent(id)}/history?${params.toString()}`,
    FleetControllerHistoryResponse,
  );
}

export function getVehicleImages(id: string): Promise<VehicleImage[]> {
  return apiFetch(
    `/api/fleet/${encodeURIComponent(id)}/images`,
    FleetVehicleImagesControllerListResponse,
  );
}

/** Replaces the whole gallery; order in the array becomes the display order. */
export function replaceVehicleImages(
  id: string,
  input: ReplaceImagesInput,
): Promise<VehicleImage[]> {
  return apiFetch(
    `/api/fleet/${encodeURIComponent(id)}/images`,
    FleetVehicleImagesControllerListResponse,
    { method: 'PUT', body: JSON.stringify(input) },
  );
}

export function getServiceRecords(
  vehicleId: string,
  query: FleetQuery = {},
): Promise<Page<VehicleServiceRecord>> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set('page', String(query.page));
  if (query.limit !== undefined) params.set('limit', String(query.limit));
  const suffix = params.size === 0 ? '' : `?${params.toString()}`;
  return apiFetch(
    `/api/fleet/${encodeURIComponent(vehicleId)}/service-records${suffix}`,
    VehicleServiceRecordsControllerListResponse,
  );
}

export function createServiceRecord(
  vehicleId: string,
  input: CreateServiceRecordInput,
): Promise<VehicleServiceRecord> {
  return apiFetch(
    `/api/fleet/${encodeURIComponent(vehicleId)}/service-records`,
    VehicleServiceRecordsControllerListResponse.shape.items.element,
    { method: 'POST', body: JSON.stringify(input) },
  );
}
