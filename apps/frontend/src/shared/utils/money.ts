/**
 * Server-side amounts are already rounded to two decimals; formatting must not
 * perform arithmetic on them.
 */
export function formatMoney(amount: number, currency: string): string {
  return `${amount.toLocaleString('cs-CZ', {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
}
