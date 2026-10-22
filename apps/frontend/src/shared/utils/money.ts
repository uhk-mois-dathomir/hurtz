import { currentLanguage } from '../i18n/language';
/**
 * Server-side amounts are already rounded to two decimals; formatting must not
 * perform arithmetic on them.
 */
export function formatMoney(amount: number, currency: string): string {
  return `${amount.toLocaleString(currentLanguage() === 'cs' ? 'cs-CZ' : 'en-GB', {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
}
