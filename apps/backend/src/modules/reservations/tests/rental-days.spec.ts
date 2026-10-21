import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { getRentalDays } from '../domain/rental-days';

describe('rental day billing in Europe/Prague', () => {
  it('counts 25 elapsed hours across autumn DST as one rental day', () => {
    assert.equal(
      getRentalDays(
        new Date('2026-10-24T08:00:00Z'),
        new Date('2026-10-25T09:00:00Z'),
        'Europe/Prague',
      ),
      1,
    );
  });

  it('counts 23 elapsed hours across spring DST as one rental day', () => {
    assert.equal(
      getRentalDays(
        new Date('2026-03-28T09:00:00Z'),
        new Date('2026-03-29T08:00:00Z'),
        'Europe/Prague',
      ),
      1,
    );
  });

  it('rounds a partial extra day up', () => {
    assert.equal(
      getRentalDays(
        new Date('2026-11-01T09:00:00Z'),
        new Date('2026-11-02T10:00:00Z'),
        'Europe/Prague',
      ),
      2,
    );
  });
});
