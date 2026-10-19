import { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import {
  adminReservationsPageSchema,
  reservationSchema,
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

  const suffix = params.size === 0 ? '' : `?${params.toString()}`;
  return apiFetch(`/api/reservations/admin${suffix}`, adminReservationsPageSchema);
}

export function pickupAdminReservation(id: string, odometerKm: number): Promise<Reservation> {
  return apiFetch(
    '/api/reservations/admin/' + encodeURIComponent(id) + '/pickup',
    reservationSchema,
    {
      method: 'PATCH',
      body: JSON.stringify({ odometerKm }),
    },
  );
}

export function returnAdminReservation(id: string, odometerKm: number): Promise<Reservation> {
  return apiFetch(
    '/api/reservations/admin/' + encodeURIComponent(id) + '/return',
    reservationSchema,
    {
      method: 'PATCH',
      body: JSON.stringify({ odometerKm }),
    },
  );
}

export function markNoShowAdminReservation(id: string): Promise<Reservation> {
  return apiFetch(
    '/api/reservations/admin/' + encodeURIComponent(id) + '/no-show',
    reservationSchema,
    {
      method: 'PATCH',
    },
  );
}
