import { NotFoundException } from '@nestjs/common';

import { AuditSource } from '../../audit/entities/audit-log.entity';
import type { AuditService } from '../../audit/services/audit.service';
import { ReservationResponseDto } from '../dto/reservation-response.dto';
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

export async function findReservationDtoOrThrow(
  repository: Pick<ReservationsRepository, 'findById'>,
  id: string,
): Promise<ReservationResponseDto> {
  return ReservationResponseDto.fromEntity(await findReservationOrThrow(repository, id));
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

/** Records an administrator audit entry inside the active transaction when an actor is present. */
export async function recordOptionalAdminAudit(
  auditService: Pick<AuditService, 'record'>,
  actorUserId: string | undefined,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown>,
  source: AuditSource = AuditSource.REST,
): Promise<void> {
  if (actorUserId === undefined) return;
  await auditService.record({
    actorUserId,
    source,
    action,
    entityType,
    entityId,
    metadata,
  });
}
