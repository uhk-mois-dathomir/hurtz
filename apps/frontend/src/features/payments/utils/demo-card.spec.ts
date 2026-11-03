import { expect, it } from 'vitest';

import {
  APPROVED_DEMO_CARD,
  DECLINED_DEMO_CARD,
  formatCardNumber,
  isExpiryValid,
  isLuhnValid,
  lastFourDigits,
} from './demo-card';

it('accepts only card numbers that satisfy the Luhn checksum', () => {
  expect(isLuhnValid(APPROVED_DEMO_CARD)).toBe(true);
  expect(isLuhnValid(DECLINED_DEMO_CARD)).toBe(true);
  expect(isLuhnValid('4242 4242 4242 4242')).toBe(true);
  expect(isLuhnValid('4242424242424243')).toBe(false);
  // Too short to be a card number, however well it adds up.
  expect(isLuhnValid('18')).toBe(false);
  expect(isLuhnValid('')).toBe(false);
});

it('groups card digits in fours and drops anything else', () => {
  expect(formatCardNumber('4242424242424242')).toBe('4242 4242 4242 4242');
  expect(formatCardNumber('4242-4242')).toBe('4242 4242');
  expect(formatCardNumber('abc')).toBe('');
  // Longer than any real card: the surplus is cut rather than shown.
  expect(formatCardNumber('1'.repeat(25))).toBe('1111 1111 1111 1111 111');
});

it('treats a card as valid through the last day of its expiry month', () => {
  const now = new Date(2026, 4, 20);
  expect(isExpiryValid('05/26', now)).toBe(true);
  expect(isExpiryValid('04/26', now)).toBe(false);
  expect(isExpiryValid('12/30', now)).toBe(true);
  expect(isExpiryValid('13/30', now)).toBe(false);
  expect(isExpiryValid('00/30', now)).toBe(false);
  expect(isExpiryValid('1230', now)).toBe(false);
});

it('exposes only the last four digits of a card', () => {
  expect(lastFourDigits('4242 4242 4242 1234')).toBe('1234');
});
