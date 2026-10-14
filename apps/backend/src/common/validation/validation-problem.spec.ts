import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ValidationError } from 'class-validator';

import { describeValidationErrors, ValidationProblemException } from './validation-problem';

function error(
  property: string,
  constraints: Record<string, string> | undefined,
  children: ValidationError[] = [],
): ValidationError {
  return { property, constraints, children };
}

describe('request validation problems', () => {
  it('keeps every message in declaration order for the problem detail', () => {
    const problem = describeValidationErrors([
      error('quoteFingerprint', {
        matches: 'quoteFingerprint must match /^[a-f0-9]{64}$/ regular expression',
        isString: 'quoteFingerprint must be a string',
      }),
      error('vehicleId', { isUuid: 'vehicleId must be a UUID' }),
    ]);

    assert.deepEqual(problem.messages, [
      'quoteFingerprint must match /^[a-f0-9]{64}$/ regular expression',
      'quoteFingerprint must be a string',
      'vehicleId must be a UUID',
    ]);
  });

  it('groups messages by the property that failed', () => {
    const problem = describeValidationErrors([
      error('email', { isEmail: 'email must be an email' }),
      error('password', { minLength: 'password must be longer than 10 characters' }),
    ]);

    assert.deepEqual(problem.errors, {
      email: ['email must be an email'],
      password: ['password must be longer than 10 characters'],
    });
  });

  it('addresses nested properties with a dotted path', () => {
    const problem = describeValidationErrors([
      error('openingHours', undefined, [
        error('0', undefined, [error('opensAt', { matches: 'opensAt must match HH:mm' })]),
      ]),
    ]);

    assert.deepEqual(problem.errors, { 'openingHours.0.opensAt': ['opensAt must match HH:mm'] });
  });

  it('exposes the field map while keeping the existing message response shape', () => {
    const exception = new ValidationProblemException([
      error('seats', { min: 'seats must not be less than 1' }),
    ]);

    assert.equal(exception.getStatus(), 400);
    assert.deepEqual(exception.fieldErrors, { seats: ['seats must not be less than 1'] });
    const response = exception.getResponse();
    assert.ok(typeof response === 'object' && response !== null && 'message' in response);
    assert.deepEqual(response.message, ['seats must not be less than 1']);
  });

  it('reports a property that failed on several constraints only once', () => {
    const problem = describeValidationErrors([
      error('odometerKm', {
        isInt: 'odometerKm must be an integer',
        min: 'odometerKm must be >= 0',
      }),
    ]);

    assert.deepEqual(Object.keys(problem.errors), ['odometerKm']);
    assert.equal(problem.errors.odometerKm?.length, 2);
  });
});
