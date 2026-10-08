import { BadRequestException } from '@nestjs/common';

import { getRentalDays } from '../../../common/time/rental-days';

const MILLISECONDS_PER_DAY = 86_400_000;
export const MAX_RENTAL_DAYS = 90;
export const MAX_BOOKING_AHEAD_DAYS = 365;
// PostgreSQL numeric(10,2) accepts up to 99,999,999.99.
export const MAX_TOTAL_PRICE_CENTS = 9_999_999_999;

export function validateRentalWindow(
  startAt: Date,
  endAt: Date,
  timeZone: string,
  now: Date,
): number {
  if (!Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime())) {
    throw new BadRequestException('Reservation dates must be valid');
  }
  if (endAt.getTime() <= startAt.getTime()) {
    throw new BadRequestException('Reservation end must be after reservation start');
  }
  if (startAt.getTime() <= now.getTime()) {
    throw new BadRequestException('Reservation start must be in the future');
  }
  if (startAt.getTime() - now.getTime() > MAX_BOOKING_AHEAD_DAYS * MILLISECONDS_PER_DAY) {
    throw new BadRequestException('Reservation start is too far in the future');
  }

  const days = getRentalDays(startAt, endAt, timeZone);
  if (days > MAX_RENTAL_DAYS) {
    throw new BadRequestException('Rental exceeds the maximum duration');
  }
  return days;
}
