import { currentLanguage } from '../i18n/language-store';

export function formatNumber(value: number): string {
  return value.toLocaleString(currentLanguage() === 'cs' ? 'cs-CZ' : 'en-GB');
}
/**
 * A formatted monetary amount. The currency comes from the server and is never
 * assumed to be CZK; `Intl` renders each one the way the active locale writes
 * it, so a Czech price reads `690 Kč` rather than `690 CZK`.
 */
export function formatMoney(amount: number, currency: string): string {
  return amount.toLocaleString(currentLanguage() === 'cs' ? 'cs-CZ' : 'en-GB', {
    style: 'currency',
    currency,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  });
}
