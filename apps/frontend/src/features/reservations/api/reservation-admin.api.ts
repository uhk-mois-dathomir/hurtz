import type { z } from 'zod';

import { apiFetch, apiSend } from '../../../shared/api/http';
import {
  ReservationChargesControllerCreateBody,
  ReservationChargesControllerListResponse,
  ReservationChargesControllerListResponseItem,
  ReservationsControllerGetForAdminResponse,
  ReservationsControllerCreateMaintenanceBody,
  ReservationsControllerGetDriverVerificationResponse,
  ReservationsControllerListMaintenanceResponse,
  ReservationsControllerListMaintenanceResponseItem,
  ReservationsControllerPickupForAdminBody,
  ReservationsControllerReturnForAdminBody,
} from '../../../shared/api/generated/hurtz.zod';
import { reservationSchema, type Reservation } from '../../../shared/api/types';

export const adminReservationSchema = ReservationsControllerGetForAdminResponse;
export const reservationChargeSchema = ReservationChargesControllerListResponseItem;
export const vehicleBlockSchema = ReservationsControllerListMaintenanceResponseItem;

export type AdminReservation = z.infer<typeof adminReservationSchema>;
export type ReservationCharge = z.infer<typeof reservationChargeSchema>;
export type VehicleBlock = z.infer<typeof vehicleBlockSchema>;
export type DriverVerification = z.infer<
  typeof ReservationsControllerGetDriverVerificationResponse
>;
export type HandoverInput = z.infer<typeof ReservationsControllerPickupForAdminBody>;
export type ReturnInput = z.infer<typeof ReservationsControllerReturnForAdminBody>;
export type CreateChargeInput = z.infer<typeof ReservationChargesControllerCreateBody>;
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

export function getReservationCharges(id: string): Promise<ReservationCharge[]> {
  return apiFetch(
    '/api/reservations/' + encodeURIComponent(id) + '/charges',
    ReservationChargesControllerListResponse,
  );
}

export function createReservationCharge(
  id: string,
  input: CreateChargeInput,
): Promise<ReservationCharge> {
  return apiFetch(adminPath(id) + '/charges', reservationChargeSchema, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function voidReservationCharge(id: string, chargeId: string): Promise<ReservationCharge> {
  return apiFetch(
    `${adminPath(id)}/charges/${encodeURIComponent(chargeId)}/void`,
    reservationChargeSchema,
    { method: 'PATCH' },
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
