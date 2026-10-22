import { currentLanguage } from '../i18n/language-store';

export function formatNumber(value: number): string {
  return value.toLocaleString(currentLanguage() === 'cs' ? 'cs-CZ' : 'en-GB');
}
/** A formatted monetary amount; currency is never assumed to be CZK. */
export function formatMoney(amount: number, currency: string): string {
  return `${amount.toLocaleString(currentLanguage() === 'cs' ? 'cs-CZ' : 'en-GB', {
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
}
