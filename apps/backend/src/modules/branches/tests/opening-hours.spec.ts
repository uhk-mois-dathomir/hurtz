import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { assertBranchOpen, validateOpeningHours } from '../domain/opening-hours';

const schedule = [
  { dayOfWeek: 1, opensAt: '08:00', closesAt: '12:00' },
  { dayOfWeek: 1, opensAt: '13:00', closesAt: '18:00' },
];

describe('branch opening hours', () => {
  it('supports unrestricted branches and adjacent periods but rejects overlaps and overnight periods', () => {
    validateOpeningHours(null);
    validateOpeningHours(schedule);
    validateOpeningHours([
      { dayOfWeek: 1, opensAt: '00:00', closesAt: '12:00' },
      { dayOfWeek: 1, opensAt: '12:00', closesAt: '24:00' },
    ]);
    for (const periods of [
      [...schedule, { dayOfWeek: 1, opensAt: '11:00', closesAt: '14:00' }],
      [{ dayOfWeek: 1, opensAt: '20:00', closesAt: '04:00' }],
      [{ dayOfWeek: 8, opensAt: '08:00', closesAt: '10:00' }],
    ])
      assert.throws(() => validateOpeningHours(periods), BadRequestException);
    assertBranchOpen(
      { openingHours: null, timeZone: 'Europe/Prague' },
      new Date('2026-11-02T23:00:00Z'),
    );
    assert.throws(
      () => assertBranchOpen({ openingHours: [], timeZone: 'Europe/Prague' }, new Date()),
      ConflictException,
    );
  });

  it('uses branch-local time in summer and winter, with opening inclusive and closing exclusive', () => {
    const branch = { openingHours: schedule, timeZone: 'Europe/Prague' };
    assertBranchOpen(branch, new Date('2026-06-01T06:00:00Z'));
    assertBranchOpen(branch, new Date('2026-11-02T07:00:00Z'));
    assert.throws(
      () => assertBranchOpen(branch, new Date('2026-11-02T11:00:00Z')),
      ConflictException,
    );
    assertBranchOpen(branch, new Date('2026-11-02T12:00:00Z'));
    assert.throws(
      () => assertBranchOpen(branch, new Date('2026-11-02T17:00:00Z')),
      ConflictException,
    );
    assert.throws(
      () => assertBranchOpen(branch, new Date('2026-11-01T09:00:00Z')),
      ConflictException,
    );
  });

  it('handles a local day different from the UTC day and 24:00 closing', () => {
    const branch = {
      openingHours: [{ dayOfWeek: 1, opensAt: '00:00', closesAt: '24:00' }],
      timeZone: 'Europe/Prague',
    };
    assertBranchOpen(branch, new Date('2026-11-01T23:30:00Z'));
    assertBranchOpen(branch, new Date('2026-11-02T22:59:59Z'));
    assert.throws(
      () => assertBranchOpen(branch, new Date('2026-11-02T23:00:00Z')),
      ConflictException,
    );
  });
});
