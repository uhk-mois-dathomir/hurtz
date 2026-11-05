import { Temporal } from 'temporal-polyfill';

export function toZonedDateTime(date: Date, timeZone: string): Temporal.ZonedDateTime {
  return Temporal.Instant.fromEpochMilliseconds(date.getTime()).toZonedDateTimeISO(timeZone);
}

export function getLocalDayBounds(
  now: Date,
  timeZone: string,
): { readonly start: Date; readonly end: Date } {
  const local = toZonedDateTime(now, timeZone);
  const nextDay = local.toPlainDate().add({ days: 1 }).toZonedDateTime(timeZone);
  return {
    start: new Date(local.startOfDay().epochMilliseconds),
    end: new Date(nextDay.epochMilliseconds),
  };
}

export function getLocalDate(date: Date, timeZone: string): string {
  return toZonedDateTime(date, timeZone).toPlainDate().toString();
}
