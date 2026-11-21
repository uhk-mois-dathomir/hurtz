import { BadRequestException, ConflictException } from '@nestjs/common';

import { toZonedDateTime } from '../../../common/time/time-zone';

export const MAX_BRANCH_OPENING_PERIODS = 42;
export const OPENING_TIME_PATTERN = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
export const CLOSING_TIME_PATTERN = /^(?:(?:[01][0-9]|2[0-3]):[0-5][0-9]|24:00)$/;

export interface BranchOpeningHours {
  dayOfWeek: number;
  opensAt: string;
  closesAt: string;
}

export function validateOpeningHours(hours: readonly BranchOpeningHours[] | null): void {
  if (hours === null) return;
  if (hours.length > MAX_BRANCH_OPENING_PERIODS)
    throw new BadRequestException({
      message: `Opening hours cannot contain more than ${MAX_BRANCH_OPENING_PERIODS} periods.`,
      code: 'BRANCH_TOO_MANY_OPENING_PERIODS',
    });
  for (const period of hours) {
    if (
      !Number.isInteger(period.dayOfWeek) ||
      period.dayOfWeek < 1 ||
      period.dayOfWeek > 7 ||
      !OPENING_TIME_PATTERN.test(period.opensAt) ||
      !CLOSING_TIME_PATTERN.test(period.closesAt) ||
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
  const local = toZonedDateTime(at, branch.timeZone);
  const time = local.toPlainTime().toString({ smallestUnit: 'minute' });
  if (
    !branch.openingHours.some(
      (period) =>
        period.dayOfWeek === local.dayOfWeek && period.opensAt <= time && time < period.closesAt,
    )
  ) {
    throw new ConflictException({
      message: 'The branch is closed at the selected pickup or return time.',
      code: 'BRANCH_CLOSED_AT_HANDOVER',
    });
  }
}
