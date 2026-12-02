import { fromMoneyCents, toMoneyCents } from '../../../common/validation/money';
import { ReservationStatus } from '../entities/reservation.entity';

export enum ReservationPaymentStatus {
  UNPAID = 'UNPAID',
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  PAID = 'PAID',
  OVERPAID = 'OVERPAID',
  /** Nothing is owed and nothing is held, e.g. a cancelled booking that was never paid. */
  NOTHING_DUE = 'NOTHING_DUE',
}

export interface ReservationBalance {
  /** The rent still owed for the booking: its current price, or zero once it can no longer take place. */
  readonly amountDue: number;
  /** Rental payments minus refunds, ignoring voided refunds. */
  readonly paidAmount: number;
  readonly remainingAmount: number;
  /** Money held beyond the amount due, which the rental office should refund. */
  readonly overpaidAmount: number;
  readonly paymentStatus: ReservationPaymentStatus;
}

interface BalanceInput {
  readonly status: ReservationStatus;
  readonly totalPrice: number;
  readonly paidCents: number;
  readonly pickupAt?: Date | null;
  readonly endAt?: Date;
  readonly now?: Date;
}

export interface RentEligibilityInput {
  readonly status: ReservationStatus;
  readonly pickupAt?: Date | null;
  readonly endAt?: Date;
}

/**
 * A confirmed booking whose scheduled rental window has already ended without
 * ever being picked up can no longer be handed over or paid.
 */
export function isExpiredUncollectedReservation(
  input: RentEligibilityInput,
  now: Date = new Date(),
): boolean {
  return (
    input.status === ReservationStatus.CONFIRMED &&
    input.pickupAt === null &&
    input.endAt !== undefined &&
    input.endAt.getTime() <= now.getTime()
  );
}

/** A cancelled, missed or expired uncollected booking never turns into a rental, so no rent is owed for it. */
export function isRentDue(input: ReservationStatus | RentEligibilityInput, now?: Date): boolean {
  if (typeof input === 'string') {
    return input !== ReservationStatus.CANCELLED && input !== ReservationStatus.NO_SHOW;
  }
  return (
    input.status !== ReservationStatus.CANCELLED &&
    input.status !== ReservationStatus.NO_SHOW &&
    !isExpiredUncollectedReservation(input, now)
  );
}

function selectPaymentStatus(dueCents: number, paidCents: number): ReservationPaymentStatus {
  if (paidCents > dueCents) return ReservationPaymentStatus.OVERPAID;
  if (dueCents === 0) return ReservationPaymentStatus.NOTHING_DUE;
  if (paidCents === dueCents) return ReservationPaymentStatus.PAID;
  return paidCents === 0
    ? ReservationPaymentStatus.UNPAID
    : ReservationPaymentStatus.PARTIALLY_PAID;
}

/** Works in whole cents so the balance never inherits floating-point rounding errors. */
export function calculateReservationBalance(input: BalanceInput): ReservationBalance {
  const dueCents = isRentDue(input, input.now) ? toMoneyCents(input.totalPrice) : 0;
  const paidCents = Math.max(0, input.paidCents);
  return {
    amountDue: fromMoneyCents(dueCents),
    paidAmount: fromMoneyCents(paidCents),
    remainingAmount: fromMoneyCents(Math.max(0, dueCents - paidCents)),
    overpaidAmount: fromMoneyCents(Math.max(0, paidCents - dueCents)),
    paymentStatus: selectPaymentStatus(dueCents, paidCents),
  };
}
