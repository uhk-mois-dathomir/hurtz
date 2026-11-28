import type { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import {
  FleetControllerCreateBody,
  FleetControllerMapResponse,
  FleetControllerCalendarResponse,
  FleetControllerHistoryResponse,
  FleetControllerUpdateBody,
  FleetVehicleImagesControllerListResponse,
  FleetVehicleImagesControllerReplaceBody,
  VehicleServiceRecordsControllerCreateBody,
  VehicleServiceRecordsControllerListResponse,
} from '../../../shared/api/generated/hurtz.zod';
import {
  fleetPageSchema,
  fleetVehicleSchema,
  type FleetVehicle,
  type VehicleStatus,
  type Page,
} from '../../../shared/api/types';

export type UpdateFleetVehicleInput = z.infer<typeof FleetControllerUpdateBody>;
export type CreateFleetVehicleInput = z.infer<typeof FleetControllerCreateBody>;

export interface FleetQuery {
  readonly query?: string;
  readonly branch?: string;
  readonly status?: VehicleStatus;
  readonly page?: number;
  readonly limit?: number;
}

export function getFleet(query: FleetQuery = {}): Promise<Page<FleetVehicle>> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set('page', String(query.page));
  if (query.limit !== undefined) params.set('limit', String(query.limit));
  if (query.query) params.set('query', query.query);
  if (query.branch) params.set('branch', query.branch);
  if (query.status) params.set('status', query.status);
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
  if (query.query) params.set('query', query.query);
  if (query.branch) params.set('branch', query.branch);
  if (query.status) params.set('status', query.status);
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

function fleetParams(query: FleetQuery): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    if (value !== undefined && value !== '') params.set(key, String(value));
  return params;
}
export function getFleetMap(query: FleetQuery = {}) {
  return apiFetch(`/api/fleet/map?${fleetParams(query)}`, FleetControllerMapResponse);
}
export function getFleetCalendar(query: FleetQuery & { startAt: string; endAt: string }) {
  return apiFetch(`/api/fleet/calendar?${fleetParams(query)}`, FleetControllerCalendarResponse);
}
export type FleetCalendar = z.infer<typeof FleetControllerCalendarResponse>;
