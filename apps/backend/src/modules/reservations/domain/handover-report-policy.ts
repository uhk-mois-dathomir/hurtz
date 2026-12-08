import { VehicleInspectionItem } from '../dto/vehicle-handover.dto';
import { HandoverStage } from '../entities/handover-report.entity';
import { ReservationStatus, type Reservation } from '../entities/reservation.entity';

/**
 * How long after a hand-over the customer's account of it is still accepted.
 * A day covers a pick-up late in the evening without letting damage from the
 * rental itself be reported as pre-existing.
 */
export const HANDOVER_REPORT_WINDOW_HOURS = 24;

const HANDOVER_REPORT_WINDOW_MS = HANDOVER_REPORT_WINDOW_HOURS * 60 * 60 * 1000;

export const VEHICLE_INSPECTION_ITEMS: readonly VehicleInspectionItem[] =
  Object.values(VehicleInspectionItem);

type HandoverTimeline = Pick<Reservation, 'status' | 'pickupAt' | 'returnAt'>;

function isWithinWindow(handoverAt: Date, now: Date): boolean {
  return now.getTime() <= handoverAt.getTime() + HANDOVER_REPORT_WINDOW_MS;
}

/**
 * The pick-up report describes the car as it was taken over; the return report
 * may be written while the car is still out (for a key drop) or shortly after
 * staff checked it in.
 */
export function isHandoverStageOpen(
  reservation: HandoverTimeline,
  stage: HandoverStage,
  now: Date,
): boolean {
  if (reservation.pickupAt === null) return false;
  if (stage === HandoverStage.PICKUP) return isWithinWindow(reservation.pickupAt, now);
  if (reservation.returnAt !== null) return isWithinWindow(reservation.returnAt, now);
  return reservation.status === ReservationStatus.CONFIRMED;
}

export function findOpenHandoverStages(
  reservation: HandoverTimeline,
  submittedStages: readonly HandoverStage[],
  now: Date,
): HandoverStage[] {
  return Object.values(HandoverStage).filter(
    (stage) => !submittedStages.includes(stage) && isHandoverStageOpen(reservation, stage, now),
  );
}

/** An unticked inspection item means something was found, and that has to be described. */
export function isHandoverDescriptionMissing(
  checklist: readonly VehicleInspectionItem[],
  conditionNotes: string | null,
): boolean {
  return (
    conditionNotes === null && VEHICLE_INSPECTION_ITEMS.some((item) => !checklist.includes(item))
  );
}
