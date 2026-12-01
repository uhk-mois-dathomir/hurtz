import type { Reservation } from '../../../shared/api/types';

export type OperationalState =
  'AWAITING_PICKUP' | 'ON_RENTAL' | 'OVERDUE' | 'AWAITING_INSPECTION' | 'CLOSED';

type ReservationTimeline = Pick<
  Reservation,
  'status' | 'pickupAt' | 'returnAt' | 'endAt' | 'afterHoursReturnReportedAt'
>;

/** Where an open booking stands at the counter right now; closed ones keep their status. */
export function getOperationalState(
  reservation: ReservationTimeline,
  now = Date.now(),
): OperationalState {
  if (reservation.status !== 'CONFIRMED' || reservation.returnAt !== null) return 'CLOSED';
  if (reservation.pickupAt === null) return 'AWAITING_PICKUP';
  if (reservation.afterHoursReturnReportedAt !== null) return 'AWAITING_INSPECTION';
  return new Date(reservation.endAt).getTime() < now ? 'OVERDUE' : 'ON_RENTAL';
}

export const OPERATIONAL_STATE_LABELS: Readonly<Record<OperationalState, string>> = {
  AWAITING_PICKUP: 'Awaiting pick-up',
  ON_RENTAL: 'On rental',
  OVERDUE: 'Overdue return',
  AWAITING_INSPECTION: 'Drop-off awaiting inspection',
  CLOSED: '',
};
