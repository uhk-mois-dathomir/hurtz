import type { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import {
  AdminControllerCreateCustomerBody,
  AdminControllerCreateCustomerResponse,
  AdminControllerGetCustomerResponse,
  AdminControllerListCustomersResponse,
  AdminControllerGetDashboardResponse,
  ReservationsControllerFindOverdueRentalsForAdminResponse,
} from '../../../shared/api/generated/hurtz.zod';
import {
  adminReservationsPageSchema,
  type Page,
  type Reservation,
  type ReservationStatus,
} from '../../../shared/api/types';

const adminDashboardSchema = AdminControllerGetDashboardResponse;

export type AdminDashboard = z.infer<typeof adminDashboardSchema>;

export const ADMIN_RESERVATION_VIEWS = [
  'TODAY_PICKUPS',
  'TODAY_RETURNS',
  'UNPAID',
  'OVERDUE',
  'AWAITING_INSPECTION',
] as const;

export type AdminReservationView = (typeof ADMIN_RESERVATION_VIEWS)[number];

export interface AdminReservationFilters {
  /** Operational queue evaluated on the server over every booking. */
  readonly view?: AdminReservationView;
  readonly customerUserId?: string;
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
  if (filters.view !== undefined) params.set('view', filters.view);
  if (filters.customerUserId !== undefined) params.set('customerUserId', filters.customerUserId);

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

const customersPageSchema = AdminControllerListCustomersResponse;
const customerDetailSchema = AdminControllerGetCustomerResponse;

export type AdminCustomer = z.infer<typeof customersPageSchema>['items'][number];
export type AdminCustomerDetail = z.infer<typeof customerDetailSchema>;
export type AdminCreateCustomerInput = z.infer<typeof AdminControllerCreateCustomerBody>;

export interface CustomerQuery extends PageQuery {
  readonly query?: string;
}

export function getAdminCustomers(query: CustomerQuery = {}): Promise<Page<AdminCustomer>> {
  const params = new URLSearchParams();
  if (query.query !== undefined && query.query !== '') params.set('query', query.query);
  if (query.page !== undefined) params.set('page', String(query.page));
  if (query.limit !== undefined) params.set('limit', String(query.limit));
  const suffix = params.size === 0 ? '' : `?${params.toString()}`;
  return apiFetch(`/api/admin/customers${suffix}`, customersPageSchema);
}

export function getAdminCustomer(userId: string): Promise<AdminCustomerDetail> {
  return apiFetch(`/api/admin/customers/${encodeURIComponent(userId)}`, customerDetailSchema);
}

export function createAdminCustomer(input: AdminCreateCustomerInput): Promise<AdminCustomerDetail> {
  return apiFetch('/api/admin/customers', AdminControllerCreateCustomerResponse, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
