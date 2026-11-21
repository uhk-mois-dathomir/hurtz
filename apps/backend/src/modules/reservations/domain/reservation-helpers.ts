import { NotFoundException } from '@nestjs/common';

import type { Reservation } from '../entities/reservation.entity';
import type { ReservationsRepository } from '../repositories/reservations.repository';

export const IDEMPOTENCY_KEY_PATTERN = /^[!-~]{1,128}$/;
export const MAX_CANCELLATION_REASON_LENGTH = 500;

export function reservationNotFoundException(): NotFoundException {
  return new NotFoundException({
    message: 'Reservation not found.',
    code: 'RESERVATION_NOT_FOUND',
  });
}

export async function findReservationOrThrow(
  repository: Pick<ReservationsRepository, 'findById'>,
  id: string,
): Promise<Reservation> {
  const reservation = await repository.findById(id);
  if (reservation === null) {
    throw reservationNotFoundException();
  }
  return reservation;
}

export async function findReservationForUpdateOrThrow(
  repository: Pick<ReservationsRepository, 'findByIdForUpdate'>,
  id: string,
): Promise<Reservation> {
  const reservation = await repository.findByIdForUpdate(id);
  if (reservation === null) {
    throw reservationNotFoundException();
  }
  return reservation;
}

export async function findCustomerReservationOrThrow(
  repository: Pick<ReservationsRepository, 'findById'>,
  id: string,
  customerUserId: string,
): Promise<Reservation> {
  const reservation = await repository.findById(id);
  if (reservation === null || reservation.customerUserId !== customerUserId) {
    throw reservationNotFoundException();
  }
  return reservation;
}

export async function findCustomerReservationForUpdateOrThrow(
  repository: Pick<ReservationsRepository, 'findByIdForUpdate'>,
  id: string,
  customerUserId: string,
): Promise<Reservation> {
  const reservation = await repository.findByIdForUpdate(id);
  if (reservation === null || reservation.customerUserId !== customerUserId) {
    throw reservationNotFoundException();
  }
  return reservation;
}
