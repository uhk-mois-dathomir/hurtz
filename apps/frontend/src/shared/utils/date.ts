import { currentLanguage } from '../i18n/language-store';
export function toDateTimeLocal(date: Date): string {
  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

export function defaultRentalInterval(): { startAt: string; endAt: string } {
  const start = new Date();
  start.setDate(start.getDate() + 1);
  start.setHours(9, 0, 0, 0);

  const end = new Date(start);
  end.setDate(end.getDate() + 3);

  return { startAt: toDateTimeLocal(start), endAt: toDateTimeLocal(end) };
}

export function formatDateTime(value: string | Date): string {
  return new Intl.DateTimeFormat(currentLanguage() === 'cs' ? 'cs-CZ' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

/** Short weekday name for a plain `YYYY-MM-DD` date, read at local noon. */
export function formatWeekday(isoDate: string): string {
  return new Intl.DateTimeFormat(currentLanguage() === 'cs' ? 'cs-CZ' : 'en-GB', {
    weekday: 'short',
  }).format(new Date(`${isoDate}T12:00:00`));
}

/** A plain `YYYY-MM-DD` calendar date, read at local noon so no time zone shifts the day. */
export function formatDate(isoDate: string): string {
  return new Intl.DateTimeFormat(currentLanguage() === 'cs' ? 'cs-CZ' : 'en-GB', {
    dateStyle: 'medium',
  }).format(new Date(`${isoDate}T12:00:00`));
}
