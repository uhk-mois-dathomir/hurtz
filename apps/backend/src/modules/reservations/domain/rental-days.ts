import { toZonedDateTime } from '../../../common/time/time-zone';

/** Bill by local wall-clock time: DST can make a rental day 23 or 25 elapsed hours. */
export function getRentalDays(startAt: Date, endAt: Date, timeZone: string): number {
  const start = toZonedDateTime(startAt, timeZone).toPlainDateTime();
  const end = toZonedDateTime(endAt, timeZone).toPlainDateTime();
  return Math.max(1, start.until(end, { smallestUnit: 'day', roundingMode: 'ceil' }).days);
}
