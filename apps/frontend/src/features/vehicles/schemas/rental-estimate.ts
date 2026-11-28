const DAY_MS = 86_400_000;

/** Mirrors the server's local wall-clock billing across 23/25-hour DST days. */
export function estimateRentalDays(
  startAt: string,
  endAt: string,
  timeZone: string,
): number | undefined {
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const wallClock = (iso: string) => {
      const parts = formatter.formatToParts(new Date(iso));
      const value = (name: Intl.DateTimeFormatPartTypes) =>
        Number(parts.find((part) => part.type === name)?.value);
      return Date.UTC(
        value('year'),
        value('month') - 1,
        value('day'),
        value('hour'),
        value('minute'),
        value('second'),
      );
    };
    const duration = wallClock(endAt) - wallClock(startAt);
    return Number.isFinite(duration) && duration > 0
      ? Math.max(1, Math.ceil(duration / DAY_MS))
      : undefined;
  } catch {
    return undefined;
  }
}
