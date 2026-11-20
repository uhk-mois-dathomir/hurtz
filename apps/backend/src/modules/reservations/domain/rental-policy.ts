import { BadRequestException } from '@nestjs/common';

import { MAX_MONEY_CENTS } from '../../../common/validation/money';
import { getRentalDays } from './rental-days';

const MILLISECONDS_PER_DAY = 86_400_000;
export const MAX_RENTAL_DAYS = 90;
export const MAX_BOOKING_AHEAD_DAYS = 365;
export const MAX_TOTAL_PRICE_CENTS = MAX_MONEY_CENTS;

export function validateRentalWindow(
  startAt: Date,
  endAt: Date,
  timeZone: string,
  now: Date,
): number {
  if (!Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime())) {
    throw new BadRequestException({
      message: 'Reservation dates must be valid',
      code: 'RESERVATION_INVALID_DATES',
    });
  }
  if (endAt.getTime() <= startAt.getTime()) {
    throw new BadRequestException({
      message: 'Reservation end must be after reservation start',
      code: 'RESERVATION_INVALID_DATE_RANGE',
    });
  }
  if (startAt.getTime() <= now.getTime()) {
    throw new BadRequestException({
      message: 'Reservation start must be in the future',
      code: 'RESERVATION_START_IN_PAST',
    });
  }
  if (startAt.getTime() - now.getTime() > MAX_BOOKING_AHEAD_DAYS * MILLISECONDS_PER_DAY) {
    throw new BadRequestException({
      message: 'Reservation start is too far in the future',
      code: 'RESERVATION_START_TOO_FAR',
    });
  }

  const days = getRentalDays(startAt, endAt, timeZone);
  if (days > MAX_RENTAL_DAYS) {
    throw new BadRequestException({
      message: 'Rental exceeds the maximum duration',
      code: 'RESERVATION_TOO_LONG',
    });
  }
  return days;
}
