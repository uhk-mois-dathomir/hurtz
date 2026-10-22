import { BadRequestException, ConflictException } from '@nestjs/common';

export interface BranchOpeningHours {
  dayOfWeek: number;
  opensAt: string;
  closesAt: string;
}

export function validateOpeningHours(hours: readonly BranchOpeningHours[] | null): void {
  if (hours === null) return;
  if (hours.length > 42)
    throw new BadRequestException({
      message: 'Opening hours cannot contain more than 42 periods.',
      code: 'BRANCH_TOO_MANY_OPENING_PERIODS',
    });
  for (const period of hours) {
    if (
      !Number.isInteger(period.dayOfWeek) ||
      period.dayOfWeek < 1 ||
      period.dayOfWeek > 7 ||
      !/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(period.opensAt) ||
      !/^(?:(?:[01][0-9]|2[0-3]):[0-5][0-9]|24:00)$/.test(period.closesAt) ||
      period.opensAt >= period.closesAt
    ) {
      throw new BadRequestException({
        message: 'Enter a valid weekday and opening and closing times.',
        code: 'BRANCH_INVALID_OPENING_PERIOD',
      });
    }
  }
  const sorted = [...hours].sort(
    (a, b) => a.dayOfWeek - b.dayOfWeek || a.opensAt.localeCompare(b.opensAt),
  );
  for (let index = 1; index < sorted.length; index++) {
    const previous = sorted[index - 1]!;
    const current = sorted[index]!;
    if (previous.dayOfWeek === current.dayOfWeek && previous.closesAt > current.opensAt) {
      throw new BadRequestException({
        message: 'Opening hours contain overlapping periods.',
        code: 'BRANCH_OPENING_PERIODS_OVERLAP',
      });
    }
  }
}

export function assertBranchOpen(
  branch: { openingHours: BranchOpeningHours[] | null; timeZone: string },
  at: Date,
): void {
  if (branch.openingHours == null) return;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: branch.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  const date = new Date(
    `${values.get('year')}-${values.get('month')}-${values.get('day')}T00:00:00Z`,
  );
  const dayOfWeek = date.getUTCDay() || 7;
  const time = `${values.get('hour')}:${values.get('minute')}`;
  if (
    !branch.openingHours.some(
      (period) =>
        period.dayOfWeek === dayOfWeek && period.opensAt <= time && time < period.closesAt,
    )
  ) {
    throw new ConflictException({
      message: 'The branch is closed at the selected pickup or return time.',
      code: 'BRANCH_CLOSED_AT_HANDOVER',
    });
  }
}
