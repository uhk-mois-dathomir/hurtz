import { BadRequestException } from '@nestjs/common';

// PostgreSQL numeric(10,2) accepts up to 99,999,999.99.
export const MAX_MONEY_AMOUNT = 99_999_999.99;
export const MAX_MONEY_CENTS = 9_999_999_999;

export function tryMoneyToCents(amount: number, allowZero = false): number | null {
  const cents = Math.round(amount * 100);
  if (
    !Number.isFinite(amount) ||
    amount < (allowZero ? 0 : 0.01) ||
    amount > MAX_MONEY_AMOUNT ||
    Math.abs(amount * 100 - cents) > 0.000001
  ) {
    return null;
  }
  return cents;
}

export function moneyToCents(
  amount: number,
  allowZero = false,
  errorResponse:
    | string
    | Record<
        string,
        unknown
      > = 'Amount is outside the supported range or has more than two decimal places',
): number {
  const cents = tryMoneyToCents(amount, allowZero);
  if (cents === null) {
    throw new BadRequestException(errorResponse);
  }
  return cents;
}

/** Converts an already-validated database or domain monetary amount to integer cents. */
export function toMoneyCents(amount: number): number {
  return Math.round(amount * 100);
}

export function fromMoneyCents(cents: number): number {
  return cents / 100;
}

export function roundMoneyAmount(amount: number): number {
  return fromMoneyCents(toMoneyCents(amount));
}
