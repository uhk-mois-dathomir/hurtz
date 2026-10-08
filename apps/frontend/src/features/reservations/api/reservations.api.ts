import { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import { reservationSchema, type Reservation } from '../../../shared/api/types';

export interface CreateReservationInput {
  readonly vehicleId: string;
  readonly startAt: string;
  readonly endAt: string;
}

export function createReservation(input: CreateReservationInput): Promise<Reservation> {
  return apiFetch('/api/reservations', reservationSchema, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getMyReservations(): Promise<Reservation[]> {
  return apiFetch('/api/reservations', z.array(reservationSchema));
}

export function cancelReservation(id: string): Promise<Reservation> {
  return apiFetch('/api/reservations/' + encodeURIComponent(id) + '/cancel', reservationSchema, {
    method: 'PATCH',
  });
}
