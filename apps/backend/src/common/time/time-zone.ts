interface ZonedDateParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

function getZonedParts(date: Date, timeZone: string): ZonedDateParts {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const values = new Map(
    formatter
      .formatToParts(date)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)]),
  );

  const required = ['year', 'month', 'day', 'hour', 'minute', 'second'] as const;
  for (const key of required) {
    if (!Number.isFinite(values.get(key))) {
      throw new RangeError(`Unable to resolve ${key} in time zone ${timeZone}`);
    }
  }

  return {
    year: values.get('year')!,
    month: values.get('month')!,
    day: values.get('day')!,
    hour: values.get('hour')!,
    minute: values.get('minute')!,
    second: values.get('second')!,
  };
}

function localDateTimeToUtc(parts: ZonedDateParts, timeZone: string): Date {
  const desiredUtcMs = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  let candidateMs = desiredUtcMs;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const actual = getZonedParts(new Date(candidateMs), timeZone);
    const actualAsUtcMs = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second,
    );
    candidateMs += desiredUtcMs - actualAsUtcMs;
  }

  return new Date(candidateMs);
}

export function getLocalDayBounds(
  now: Date,
  timeZone: string,
): { readonly start: Date; readonly end: Date } {
  const local = getZonedParts(now, timeZone);
  const start = localDateTimeToUtc({ ...local, hour: 0, minute: 0, second: 0 }, timeZone);

  const nextDayUtc = new Date(Date.UTC(local.year, local.month - 1, local.day) + 86_400_000);
  const end = localDateTimeToUtc(
    {
      year: nextDayUtc.getUTCFullYear(),
      month: nextDayUtc.getUTCMonth() + 1,
      day: nextDayUtc.getUTCDate(),
      hour: 0,
      minute: 0,
      second: 0,
    },
    timeZone,
  );

  return { start, end };
}

export function getLocalDate(date: Date, timeZone: string): string {
  const { year, month, day } = getZonedParts(date, timeZone);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
