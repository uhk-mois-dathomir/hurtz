import { describe, expect, it, afterEach } from 'vitest';
import { setLanguage, type Language } from '../i18n/language-store';
import { ApiError } from './http';
import { localizedError } from './localized-error';

afterEach(() => setLanguage('cs'));

function withLanguage(language: Language) {
  setLanguage(language);
}

describe('localized API errors', () => {
  it('translates a known business code to Czech', () => {
    withLanguage('cs');
    expect(localizedError({ code: 'RESERVATION_OVERLAP', detail: 'Already booked.' })).toContain(
      'jinou rezervaci',
    );
  });
  it('does not display raw English details for an unrecognized code in Czech', () => {
    withLanguage('cs');
    expect(
      localizedError({ code: 'FUTURE_NEW_CODE', detail: 'Sensitive unknown internal wording' }),
    ).not.toContain('Sensitive unknown');
  });
  it('keeps the original English diagnostic detail in English mode', () => {
    withLanguage('en');
    expect(localizedError({ code: 'FUTURE_NEW_CODE', detail: 'Original error detail' })).toBe(
      'Original error detail',
    );
  });
  it('formats money using cents without floating-point currency assumptions', () => {
    withLanguage('cs');
    expect(
      localizedError({
        code: 'PAYMENT_EXCEEDS_REMAINING',
        detail: 'Over limit',
        params: {
          requestedCents: 20000,
          remainingCents: 10000,
          currency: 'CZK',
        },
      }),
    ).toContain('100');
  });
});

it('localizes an HTTP failure without a Problem Details response', () => {
  setLanguage('cs');
  expect(new ApiError('Request failed with status 502', 502).getLocalizedMessage()).toBe(
    'Služba je dočasně nedostupná.',
  );
  setLanguage('en');
  expect(new ApiError('Request failed with status 502', 502).getLocalizedMessage()).toBe(
    'Request failed with status 502',
  );
});

it('uses a readable fallback when error parameters contain invalid dates or currencies', () => {
  setLanguage('cs');
  expect(
    localizedError({
      code: 'PICKUP_TOO_EARLY',
      detail: 'Early',
      params: { scheduledPickupDate: 'invalid-date', plannedStartAt: 'invalid-date' },
    }),
  ).toContain('příliš brzy');
  expect(
    localizedError({
      code: 'PICKUP_TOO_LATE',
      detail: 'Late',
      params: { scheduledPickupDate: '2026-12-10' },
    }),
  ).toContain('Označte rezervaci jako nevyzvednutou');
  expect(
    localizedError({
      code: 'PAYMENT_EXCEEDS_REMAINING',
      detail: 'Over limit',
      params: { requestedCents: 100, remainingCents: 50, currency: 'invalid-currency' },
    }),
  ).toContain('překračuje');
});
