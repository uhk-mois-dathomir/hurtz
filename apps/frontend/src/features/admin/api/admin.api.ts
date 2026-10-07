import { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import {
  reservationSchema,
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
}

export function getAdminDashboard(): Promise<AdminDashboard> {
  return apiFetch('/api/admin/dashboard', adminDashboardSchema);
}

export function getAdminReservations(
  filters: AdminReservationFilters,
): Promise<Reservation[]> {
  const params = new URLSearchParams();

  if (filters.status !== undefined) params.set('status', filters.status);
  if (filters.query !== undefined && filters.query !== '') {
    params.set('query', filters.query);
  }
  if (filters.startFrom !== undefined) params.set('startFrom', filters.startFrom);
  if (filters.startTo !== undefined) params.set('startTo', filters.startTo);

  const suffix = params.size === 0 ? '' : `?${params.toString()}`;
  return apiFetch(
    `/api/reservations/admin${suffix}`,
    z.array(reservationSchema),
  );
}

export function completeAdminReservation(id: string): Promise<Reservation> {
  return apiFetch(
    `/api/reservations/admin/${encodeURIComponent(id)}/complete`,
    reservationSchema,
    { method: 'PATCH' },
  );
}
