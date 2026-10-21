import { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import { ReservationsControllerFindOverdueRentalsForAdminResponse } from '../../../shared/api/generated/hurtz.zod';
import {
  adminReservationsPageSchema,
  type Page,
  type Reservation,
  type ReservationStatus,
} from '../../../shared/api/types';

const adminDashboardSchema = z.object({
  totalVehicles: z.number().int().nonnegative(),
  availableVehicles: z.number().int().nonnegative(),
  rentedVehicles: z.number().int().nonnegative(),
  maintenanceVehicles: z.number().int().nonnegative(),
  inactiveVehicles: z.number().int().nonnegative(),
  totalReservations: z.number().int().nonnegative(),
  activeReservations: z.number().int().nonnegative(),
  todayPickups: z.number().int().nonnegative(),
  bookedRevenue: z.number().nonnegative(),
});

export type AdminDashboard = z.infer<typeof adminDashboardSchema>;

export interface AdminReservationFilters {
  readonly status?: ReservationStatus;
  readonly query?: string;
  readonly startFrom?: string;
  readonly startTo?: string;
  readonly page?: number;
  readonly limit?: number;
  /** Pick-up ordering; ASC lists the nearest pick-ups first. */
  readonly order?: 'ASC' | 'DESC';
}

export function getAdminDashboard(): Promise<AdminDashboard> {
  return apiFetch('/api/admin/dashboard', adminDashboardSchema);
}

export function getAdminReservations(filters: AdminReservationFilters): Promise<Page<Reservation>> {
  const params = new URLSearchParams();
  params.set('includeTotal', 'false');

  if (filters.status !== undefined) params.set('status', filters.status);
  if (filters.query !== undefined && filters.query !== '') {
    params.set('query', filters.query);
  }
  if (filters.startFrom !== undefined) params.set('startFrom', filters.startFrom);
  if (filters.startTo !== undefined) params.set('startTo', filters.startTo);
  if (filters.page !== undefined) params.set('page', String(filters.page));
  if (filters.limit !== undefined) params.set('limit', String(filters.limit));
  if (filters.order !== undefined) params.set('order', filters.order);

  const suffix = params.size === 0 ? '' : `?${params.toString()}`;
  return apiFetch(`/api/reservations/admin${suffix}`, adminReservationsPageSchema);
}

export interface PageQuery {
  readonly page?: number;
  readonly limit?: number;
}

/** Rentals whose return time has passed while the car is still out. */
export function getOverdueRentals(query: PageQuery = {}): Promise<Page<Reservation>> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set('page', String(query.page));
  if (query.limit !== undefined) params.set('limit', String(query.limit));
  const suffix = params.size === 0 ? '' : `?${params.toString()}`;
  return apiFetch(
    `/api/reservations/admin/overdue${suffix}`,
    ReservationsControllerFindOverdueRentalsForAdminResponse,
  );
}
