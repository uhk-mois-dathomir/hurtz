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
