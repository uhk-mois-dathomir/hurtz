/**
 * Validation for the simulated payment gateway. The rules mirror what a real
 * gateway checks before it even contacts an issuer, so the demo behaves
 * plausibly, but no card data ever leaves the browser.
 */

/** The demo card that always comes back declined, so the failure path is reachable. */
export const DECLINED_DEMO_CARD = '4000000000000002';

/** The demo card that always succeeds. */
export const APPROVED_DEMO_CARD = '4242424242424242';

const MIN_CARD_DIGITS = 13;
const MAX_CARD_DIGITS = 19;
const CARD_GROUP_SIZE = 4;
const CENTURY = 2000;

export function cardDigits(value: string): string {
  return value.replace(/\D/g, '');
}

/** Groups the digits in fours, the way a card is printed. */
export function formatCardNumber(value: string): string {
  const digits = cardDigits(value).slice(0, MAX_CARD_DIGITS);
  const groups = digits.match(new RegExp(`.{1,${CARD_GROUP_SIZE}}`, 'g'));
  return groups === null ? '' : groups.join(' ');
}

/** The Luhn checksum every card number satisfies. */
export function isLuhnValid(value: string): boolean {
  const digits = cardDigits(value);
  if (digits.length < MIN_CARD_DIGITS || digits.length > MAX_CARD_DIGITS) return false;

  let sum = 0;
  let isDoubled = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = Number(digits[index]);
    if (isDoubled) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    isDoubled = !isDoubled;
  }
  return sum % 10 === 0;
}

/** `MM/YY`, and not already past. */
export function isExpiryValid(value: string, now = new Date()): boolean {
  const match = /^(0[1-9]|1[0-2])\s*\/\s*(\d{2})$/.exec(value.trim());
  if (match === null) return false;

  const month = Number(match[1]);
  const year = CENTURY + Number(match[2]);
  // A card stays valid through the last day of its expiry month.
  const expiresAfter = new Date(year, month, 1);
  return expiresAfter.getTime() > now.getTime();
}

/** Only the last four digits are ever shown back to the operator. */
export function lastFourDigits(value: string): string {
  return cardDigits(value).slice(-CARD_GROUP_SIZE);
}

/** Stands in for the issuer's authorisation reference. */
export function createAuthorisationCode(): string {
  return Math.random().toString(36).slice(2, 10).toUpperCase();
}
