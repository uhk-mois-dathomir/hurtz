import type { z } from 'zod';

import { apiFetch, apiSend } from '../../../shared/api/http';
import {
  ReservationsControllerChangeForAdminBody,
  ReservationsControllerCreateForAdminBody,
  ReservationsControllerQuoteChangeForAdminResponse,
  ReservationsControllerGetForAdminResponse,
  ReservationsControllerCreateMaintenanceBody,
  ReservationsControllerGetDriverVerificationResponse,
  ReservationsControllerGetHandoverReportsForAdminResponse,
  ReservationsControllerGetPickupReadinessResponse,
  ReservationsControllerListMaintenanceResponse,
  ReservationsControllerListMaintenanceResponseItem,
  ReservationsControllerPickupForAdminBody,
  ReservationsControllerReturnForAdminBody,
} from '../../../shared/api/generated/hurtz.zod';
import { reservationSchema, type Reservation } from '../../../shared/api/types';

export const adminReservationSchema = ReservationsControllerGetForAdminResponse;
export const vehicleBlockSchema = ReservationsControllerListMaintenanceResponseItem;

export type AdminReservation = z.infer<typeof adminReservationSchema>;
export type VehicleBlock = z.infer<typeof vehicleBlockSchema>;
export type DriverVerification = z.infer<
  typeof ReservationsControllerGetDriverVerificationResponse
>;
export type PickupReadiness = z.infer<typeof ReservationsControllerGetPickupReadinessResponse>;
export type HandoverInput = z.infer<typeof ReservationsControllerPickupForAdminBody>;
export type ReturnInput = z.infer<typeof ReservationsControllerReturnForAdminBody>;
export type AdminCreateReservationInput = z.infer<typeof ReservationsControllerCreateForAdminBody>;
export type AdminChangeReservationInput = z.infer<typeof ReservationsControllerChangeForAdminBody>;
export type AdminReservationChangeQuote = z.infer<
  typeof ReservationsControllerQuoteChangeForAdminResponse
>;
export type CreateVehicleBlockInput = z.infer<typeof ReservationsControllerCreateMaintenanceBody>;

const adminPath = (id: string): string => '/api/reservations/admin/' + encodeURIComponent(id);

/**
 * Administrator lookup. The customer endpoint filters by the signed-in account,
 * so the back office cannot use it to open somebody else's booking.
 */
export function getAdminReservation(id: string): Promise<AdminReservation> {
  return apiFetch(adminPath(id), adminReservationSchema);
}

export function pickupReservation(id: string, input: HandoverInput): Promise<Reservation> {
  return apiFetch(adminPath(id) + '/pickup', reservationSchema, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function returnReservation(id: string, input: ReturnInput): Promise<Reservation> {
  return apiFetch(adminPath(id) + '/return', reservationSchema, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

/** Phone or walk-in booking: the server applies the same rules as a customer booking. */
export function createReservationForCustomer(
  input: AdminCreateReservationInput,
  idempotencyKey?: string,
): Promise<Reservation> {
  return apiFetch('/api/reservations/admin', reservationSchema, {
    method: 'POST',
    headers: idempotencyKey === undefined ? undefined : { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(input),
  });
}

export function quoteAdminReservationChange(
  id: string,
  input: { readonly startAt: string; readonly endAt: string },
): Promise<AdminReservationChangeQuote> {
  return apiFetch(
    adminPath(id) + '/change-quote',
    ReservationsControllerQuoteChangeForAdminResponse,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function changeAdminReservation(
  id: string,
  input: AdminChangeReservationInput,
): Promise<Reservation> {
  return apiFetch(adminPath(id) + '/change', reservationSchema, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function cancelAdminReservation(id: string, reason?: string): Promise<Reservation> {
  return apiFetch(adminPath(id) + '/cancel', reservationSchema, {
    method: 'PATCH',
    body: JSON.stringify(reason === undefined ? {} : { reason }),
  });
}

export function markNoShow(id: string): Promise<Reservation> {
  return apiFetch(adminPath(id) + '/no-show', reservationSchema, { method: 'PATCH' });
}

/** Licence details captured at pick-up; null before pick-up or for legacy rentals. */
export function getDriverVerification(id: string): Promise<DriverVerification> {
  return apiFetch(
    adminPath(id) + '/driver-verification',
    ReservationsControllerGetDriverVerificationResponse,
  );
}

/** Authoritative server-side pickup readiness checks and informative payment status. */
export function getPickupReadiness(id: string): Promise<PickupReadiness> {
  return apiFetch(
    adminPath(id) + '/pickup-readiness',
    ReservationsControllerGetPickupReadinessResponse,
  );
}

const maintenancePath = (vehicleId: string): string =>
  '/api/reservations/admin/vehicles/' + encodeURIComponent(vehicleId) + '/maintenance';

export function getVehicleBlocks(vehicleId: string): Promise<VehicleBlock[]> {
  return apiFetch(maintenancePath(vehicleId), ReservationsControllerListMaintenanceResponse);
}

export function createVehicleBlock(
  vehicleId: string,
  input: CreateVehicleBlockInput,
): Promise<VehicleBlock> {
  return apiFetch(maintenancePath(vehicleId), vehicleBlockSchema, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function deleteVehicleBlock(vehicleId: string, blockId: string): Promise<void> {
  return apiSend(`${maintenancePath(vehicleId)}/${encodeURIComponent(blockId)}`, {
    method: 'DELETE',
  });
}

/** Hand-over reports written by the customer, for comparison with the staff record. */
export function getAdminHandoverReports(id: string) {
  return apiFetch(
    adminPath(id) + '/handover-reports',
    ReservationsControllerGetHandoverReportsForAdminResponse,
  );
}
