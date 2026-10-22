import { describe, expect, it } from 'vitest';
import { moneyInput } from './money-input';

describe('monetary form input', () => {
  const payment = moneyInput(0.01, 'Invalid amount');
  it.each(['1234,50', '1234.50', ' 1234,50 '])(
    'normalizes %s for a numeric API payload',
    (input) => {
      expect(Number(payment.parse(input))).toBe(1234.5);
    },
  );
  it.each(['', ' ', '0', '-1', '1.001', '1,001', '1e3', '0x10', 'Infinity', '100000000', '1,2.3'])(
    'rejects invalid or unsupported money %s',
    (input) => {
      expect(payment.safeParse(input).success).toBe(false);
    },
  );
  it('allows zero for service costs and the largest supported amount', () => {
    expect(moneyInput(0, 'Invalid cost').parse('0')).toBe('0');
    expect(payment.parse('99999999,99')).toBe('99999999.99');
  });
});
