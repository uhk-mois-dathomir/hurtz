import { describe, expect, it, vi, afterEach } from 'vitest';
import { localizedError } from './localized-error';

afterEach(() => vi.unstubAllGlobals());

function withLanguage(language: string) {
  vi.stubGlobal('document', { documentElement: { lang: language } });
}

describe('localized API errors', () => {
  it('translates a known business code to Czech', () => {
    withLanguage('cs');
    expect(localizedError({ code: 'RESERVATION_OVERLAP', detail: 'Already booked.' })).toContain('jinou rezervaci');
  });
  it('does not display raw English details for an unrecognized code in Czech', () => {
    withLanguage('cs');
    expect(localizedError({ code: 'FUTURE_NEW_CODE', detail: 'Sensitive unknown internal wording' }))
      .not.toContain('Sensitive unknown');
  });
  it('keeps the original English diagnostic detail in English mode', () => {
    withLanguage('en');
    expect(localizedError({ code: 'FUTURE_NEW_CODE', detail: 'Original error detail' }))
      .toBe('Original error detail');
  });
  it('formats money using cents without floating-point currency assumptions', () => {
    withLanguage('cs');
    expect(localizedError({ code: 'PAYMENT_EXCEEDS_REMAINING', detail: 'Over limit', params: {
      requestedCents: 20000, remainingCents: 10000, currency: 'CZK',
    } })).toContain('100');
  });
});
