import { BadRequestException } from '@nestjs/common';
export function moneyToCents(amount: number, allowZero = false): number {
  const cents = Math.round(amount * 100);
  if (
    !Number.isFinite(amount) ||
    amount < (allowZero ? 0 : 0.01) ||
    amount > 99999999.99 ||
    Math.abs(amount * 100 - cents) > 0.000001
  ) {
    throw new BadRequestException(
      'Amount is outside the supported range or has more than two decimal places',
    );
  }
  return cents;
}
