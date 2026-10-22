import { describe, expect, it } from 'vitest';
import { translateText } from './translate';

describe('interface translations', () => {
  it('translates backend enum labels without changing their values', () => {
    expect(translateText('CONFIRMED', 'cs')).toBe('Potvrzeno');
    expect(translateText('CONFIRMED', 'en')).toBe('CONFIRMED');
    expect(translateText('BANK_TRANSFER', 'cs')).toBe('Bankovní převod');
  });
  it('translates validation messages and preserves unknown text as fallback', () => {
    expect(translateText('Invalid email', 'cs')).toBe('Neplatná e-mailová adresa.');
    expect(translateText('Unknown provider message', 'cs')).toBe('Unknown provider message');
  });
});
