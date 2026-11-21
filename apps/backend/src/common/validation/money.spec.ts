import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BadRequestException } from '@nestjs/common';

import {
  fromMoneyCents,
  MAX_MONEY_AMOUNT,
  MAX_MONEY_CENTS,
  moneyToCents,
  roundMoneyAmount,
  toMoneyCents,
  tryMoneyToCents,
} from './money';

describe('money helpers', () => {
  it('converts valid amounts at boundary values', () => {
    assert.equal(moneyToCents(0.01), 1);
    assert.equal(moneyToCents(19.99), 1999);
    assert.equal(moneyToCents(MAX_MONEY_AMOUNT), MAX_MONEY_CENTS);
    assert.equal(moneyToCents(0, true), 0);
    assert.equal(fromMoneyCents(1999), 19.99);
    assert.equal(fromMoneyCents(MAX_MONEY_CENTS), MAX_MONEY_AMOUNT);
    assert.equal(toMoneyCents(0), 0);
    assert.equal(toMoneyCents(0.3), 30);
    assert.equal(roundMoneyAmount(0.1 + 0.2), 0.3);
  });

  it('rejects zero by default, negative values, excessive precision, and amounts above max', () => {
    assert.equal(tryMoneyToCents(0), null);
    assert.equal(tryMoneyToCents(-0.01, true), null);
    assert.equal(tryMoneyToCents(0.001), null);
    assert.equal(tryMoneyToCents(1.234), null);
    assert.equal(tryMoneyToCents(MAX_MONEY_AMOUNT + 0.01), null);
    assert.equal(tryMoneyToCents(Number.NaN), null);
    assert.equal(tryMoneyToCents(Number.POSITIVE_INFINITY), null);

    assert.throws(() => moneyToCents(0), BadRequestException);
    assert.throws(
      () => moneyToCents(0, false, { message: 'Invalid', code: 'PAYMENT_INVALID_AMOUNT' }),
      (error: unknown) =>
        error instanceof BadRequestException &&
        typeof error.getResponse() === 'object' &&
        (error.getResponse() as { code?: string }).code === 'PAYMENT_INVALID_AMOUNT',
    );
  });
});
