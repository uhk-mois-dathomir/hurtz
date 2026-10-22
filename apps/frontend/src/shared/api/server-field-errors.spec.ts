import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ApiError } from './http';
import { splitServerFieldErrors, summarizeServerError } from './server-field-errors';

import { setLanguage } from '../i18n/language-store';

beforeEach(() => setLanguage('en'));
afterEach(() => setLanguage('cs'));

const FIELDS = ['email', 'password', 'openingHours'] as const;

describe('splitServerFieldErrors', () => {
  it('assigns a message to the field the server named', () => {
    const error = new ApiError('email must be an email', 400, {
      email: ['email must be an email'],
    });

    expect(splitServerFieldErrors(error, FIELDS).fields).toEqual([
      { name: 'email', message: 'email must be an email' },
    ]);
  });

  it('joins several constraint messages for one field', () => {
    const error = new ApiError('detail', 400, {
      password: ['password must be a string', 'password must be longer than 10 characters'],
    });

    expect(splitServerFieldErrors(error, FIELDS).fields).toEqual([
      {
        name: 'password',
        message: 'password must be a string; password must be longer than 10 characters',
      },
    ]);
  });

  it('attributes a nested path to its root field', () => {
    const error = new ApiError('detail', 400, {
      'openingHours.0.opensAt': ['opensAt must match HH:mm'],
    });

    expect(splitServerFieldErrors(error, FIELDS).fields).toEqual([
      { name: 'openingHours', message: 'opensAt must match HH:mm' },
    ]);
  });

  it('keeps messages for unknown fields instead of hiding them', () => {
    const error = new ApiError('detail', 400, { quoteFingerprint: ['must be a string'] });
    const assigned = splitServerFieldErrors(error, FIELDS);

    expect(assigned.fields).toEqual([]);
    expect(assigned.unassigned).toEqual(['must be a string']);
  });

  it('returns nothing to assign for a non-validation failure', () => {
    const assigned = splitServerFieldErrors(new ApiError('Conflict', 409), FIELDS);

    expect(assigned.fields).toEqual([]);
    expect(assigned.unassigned).toEqual([]);
  });

  it('ignores an error that did not come from the API client', () => {
    expect(splitServerFieldErrors(new Error('boom'), FIELDS).fields).toEqual([]);
  });
});

describe('summarizeServerError', () => {
  it('stays silent when every message landed on a field', () => {
    const error = new ApiError('email must be an email', 400, {
      email: ['email must be an email'],
    });

    expect(summarizeServerError(error, splitServerFieldErrors(error, FIELDS))).toBeNull();
  });

  it('surfaces messages that matched no field', () => {
    const error = new ApiError('detail', 400, { vehicleId: ['vehicleId must be a UUID'] });

    expect(summarizeServerError(error, splitServerFieldErrors(error, FIELDS))).toBe(
      'vehicleId must be a UUID',
    );
  });

  it('falls back to the problem detail for a non-validation failure', () => {
    const error = new ApiError('Reservation dates conflict', 409);

    expect(summarizeServerError(error, splitServerFieldErrors(error, FIELDS))).toBe(
      'Reservation dates conflict',
    );
  });

  it('reports nothing when there is no error', () => {
    expect(summarizeServerError(null, { fields: [], unassigned: [] })).toBeNull();
  });
});

it('translates server field constraints and unmatched summaries in Czech', () => {
  setLanguage('cs');
  const error = new ApiError('Validation failed', 400, {
    email: ['email must be an email'],
    password: ['password must be longer than or equal to 10 characters'],
    vehicleId: ['vehicleId must be a UUID'],
  });
  const assigned = splitServerFieldErrors(error, FIELDS);
  expect(assigned.fields).toEqual([
    { name: 'email', message: 'Zadejte platnou e-mailovou adresu.' },
    { name: 'password', message: 'Zadejte alespoň 10 znaků.' },
  ]);
  expect(summarizeServerError(error, assigned)).toBe('Zadejte platný identifikátor.');
});
