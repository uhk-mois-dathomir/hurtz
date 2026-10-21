const MILLISECONDS_PER_DAY = 86_400_000;

/** Bill by local wall-clock time: DST can make a rental day 23 or 25 elapsed hours. */
export function getRentalDays(startAt: Date, endAt: Date, timeZone: string): number {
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

  function asLocalTimestamp(value: Date): number {
    const parts = Object.fromEntries(
      formatter.formatToParts(value).map(({ type, value: part }) => [type, part]),
    );
    return Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second),
      value.getUTCMilliseconds(),
    );
  }

  return Math.max(
    1,
    Math.ceil((asLocalTimestamp(endAt) - asLocalTimestamp(startAt)) / MILLISECONDS_PER_DAY),
  );
}
