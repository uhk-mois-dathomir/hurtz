import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { validateRentalWindow } from '../domain/rental-policy';

describe('availability and booking share rental policy', () => {
  const now = new Date('2026-10-08T12:00:00.000Z');
  it('refuses a start already passed', () => {
    assert.throws(
      () =>
        validateRentalWindow(
          new Date('2026-10-08T11:59:59.999Z'),
          new Date('2026-10-09T12:00:00.000Z'),
          'Europe/Prague',
          now,
        ),
      BadRequestException,
    );
  });
  it('accepts strictly future start', () => {
    assert.equal(
      validateRentalWindow(
        new Date('2026-10-09T12:00:00.000Z'),
        new Date('2026-10-10T12:00:00.000Z'),
        'Europe/Prague',
        now,
      ),
      1,
    );
  });
});
