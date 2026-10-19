import type { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import {
  ReservationsControllerCreateMaintenanceBody,
  ReservationsControllerGetDriverVerificationResponse,
  ReservationsControllerListMaintenanceResponse,
  ReservationsControllerListMaintenanceResponseItem,
  ReservationsControllerPickupForAdminBody,
  ReservationsControllerReturnForAdminBody,
} from '../../../shared/api/generated/hurtz.zod';
import { reservationSchema, type Reservation } from '../../../shared/api/types';

export const vehicleBlockSchema = ReservationsControllerListMaintenanceResponseItem;

export type VehicleBlock = z.infer<typeof vehicleBlockSchema>;
export type DriverVerification = z.infer<
  typeof ReservationsControllerGetDriverVerificationResponse
>;
export type HandoverInput = z.infer<typeof ReservationsControllerPickupForAdminBody>;
export type ReturnInput = z.infer<typeof ReservationsControllerReturnForAdminBody>;
export type CreateVehicleBlockInput = z.infer<typeof ReservationsControllerCreateMaintenanceBody>;

const adminPath = (id: string): string => '/api/reservations/admin/' + encodeURIComponent(id);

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

export async function deleteVehicleBlock(vehicleId: string, blockId: string): Promise<void> {
  const response = await fetch(`${maintenancePath(vehicleId)}/${encodeURIComponent(blockId)}`, {
    method: 'DELETE',
  });
  if (!response.ok) throw new Error('Could not remove the maintenance block');
}
