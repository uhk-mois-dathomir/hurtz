import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  CONTRACT_MISMATCH_MESSAGE,
  NETWORK_FAILURE_MESSAGE,
  UNKNOWN_FAILURE_MESSAGE,
  describeError,
} from './describe-error';
import { ApiError } from './http';
import { setLanguage } from '../i18n/language-store';

afterEach(() => setLanguage('cs'));

describe('describeError', () => {
  it('passes a server problem through the localized error mapping', () => {
    setLanguage('cs');
    const described = describeError(
      new ApiError('Vehicle not found', 404, {}, { code: 'VEHICLE_NOT_FOUND', detail: 'nope' }),
    );

    expect(described.message).toBe('Vozidlo nebylo nalezeno.');
    expect(described.isLocalized).toBe(true);
    expect(described.detail).toBeUndefined();
  });

  it('replaces a response schema failure with translatable wording and keeps the detail', () => {
    const parsed = z.object({ total: z.number() }).safeParse({ total: 'many' });
    expect(parsed.success).toBe(false);
    if (parsed.success) return;

    const described = describeError(parsed.error);

    expect(described.message).toBe(CONTRACT_MISMATCH_MESSAGE);
    expect(described.isLocalized).toBe(false);
    expect(described.detail).toContain('total');
  });

  it('explains a failed fetch as a connection problem', () => {
    const described = describeError(new TypeError('Failed to fetch'));

    expect(described.message).toBe(NETWORK_FAILURE_MESSAGE);
    expect(described.detail).toBe('Failed to fetch');
  });

  it('never leaks a non-error rejection as a message', () => {
    expect(describeError('boom')).toEqual({
      message: UNKNOWN_FAILURE_MESSAGE,
      isLocalized: false,
    });
  });
});
