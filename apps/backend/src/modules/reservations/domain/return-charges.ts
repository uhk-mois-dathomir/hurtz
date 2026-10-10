import { BadRequestException } from '@nestjs/common';
import { moneyToCents } from '../../../common/validation/money';
import { MAX_TOTAL_PRICE_CENTS } from './rental-policy';
import { ReservationChargeKind } from '../entities/reservation-charge.entity';

export interface ReturnCharge {
  kind: ReservationChargeKind;
  source: 'RETURN_MILEAGE' | 'RETURN_LATE';
  description: string;
  amount: number;
}

/** Agreed mileage is pooled across all booked days; late time uses started hours. */
export function calculateReturnCharges(input: {
  includedKmSnapshot: number | null;
  extraKmRateSnapshot: number;
  lateReturnHourlyRateSnapshot: number;
  pickupOdometerKm: number;
  returnOdometerKm: number;
  endAt: Date;
  returnAt: Date;
}): ReturnCharge[] {
  const excessKm =
    input.includedKmSnapshot == null
      ? 0
      : Math.max(0, input.returnOdometerKm - input.pickupOdometerKm - input.includedKmSnapshot);
  const lateHours = Math.max(
    0,
    Math.ceil((input.returnAt.getTime() - input.endAt.getTime()) / 3600000),
  );
  const result: ReturnCharge[] = [];
  const add = (
    units: number,
    rate: number,
    kind: ReservationChargeKind,
    source: ReturnCharge['source'],
    description: string,
  ) => {
    const cents = units * moneyToCents(rate, true);
    if (!Number.isSafeInteger(cents) || cents > MAX_TOTAL_PRICE_CENTS)
      throw new BadRequestException('Return charge exceeds the supported maximum');
    if (cents > 0) result.push({ kind, source, description, amount: cents / 100 });
  };
  add(
    excessKm,
    input.extraKmRateSnapshot ?? 0,
    ReservationChargeKind.MILEAGE,
    'RETURN_MILEAGE',
    `${excessKm} excess kilometres`,
  );
  add(
    lateHours,
    input.lateReturnHourlyRateSnapshot ?? 0,
    ReservationChargeKind.LATE_RETURN,
    'RETURN_LATE',
    `${lateHours} started hours of late return`,
  );
  return result;
}
