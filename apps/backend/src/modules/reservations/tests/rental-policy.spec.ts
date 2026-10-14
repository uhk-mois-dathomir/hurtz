import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { BadRequestException } from '@nestjs/common';

import { MAX_RENTAL_DAYS, validateRentalWindow } from '../domain/rental-policy';

const NOW = new Date('2026-10-08T12:00:00Z');
const TIME_ZONE = 'Europe/Prague';

describe('rental window rules', () => {
  it('allows a normal rental and caps the maximum rental duration', () => {
    const start = new Date('2026-11-01T09:00:00Z');
    const end = new Date(start.getTime() + MAX_RENTAL_DAYS * 86_400_000);
    assert.equal(validateRentalWindow(start, end, TIME_ZONE, NOW), MAX_RENTAL_DAYS);
    assert.throws(
      () => validateRentalWindow(start, new Date(end.getTime() + 86_400_000), TIME_ZONE, NOW),
      BadRequestException,
    );
  });

  it('rejects rental availability queries for past and current starts', () => {
    const end = new Date(NOW.getTime() + 86_400_000);
    assert.throws(
      () => validateRentalWindow(new Date(NOW.getTime() - 1), end, TIME_ZONE, NOW),
      BadRequestException,
    );
    assert.throws(() => validateRentalWindow(NOW, end, TIME_ZONE, NOW), BadRequestException);
  });

  it('rejects booking more than one year ahead', () => {
    assert.throws(
      () =>
        validateRentalWindow(
          new Date('2028-01-01T09:00:00Z'),
          new Date('2028-01-02T09:00:00Z'),
          TIME_ZONE,
          NOW,
        ),
      BadRequestException,
    );
  });

  it('rejects invalid or reversed times', () => {
    assert.throws(
      () => validateRentalWindow(new Date('invalid'), NOW, TIME_ZONE, NOW),
      BadRequestException,
    );
    assert.throws(() => validateRentalWindow(NOW, NOW, TIME_ZONE, NOW), BadRequestException);
  });
});
