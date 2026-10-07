import { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import { reservationSchema, type Reservation } from '../../../shared/api/types';

export interface CreateReservationInput {
  readonly vehicleId: string;
  readonly customerName: string;
  readonly customerEmail: string;
  readonly startAt: string;
  readonly endAt: string;
}

export function createReservation(input: CreateReservationInput): Promise<Reservation> {
  return apiFetch('/api/reservations', reservationSchema, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getReservationsByEmail(email: string): Promise<Reservation[]> {
  const params = new URLSearchParams({ email });
  return apiFetch(`/api/reservations?${params.toString()}`, z.array(reservationSchema));
}
