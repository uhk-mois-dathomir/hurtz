import { currentLanguage } from './language-store';
import { translateText } from './translate';

/** Class-validator includes property names and bounds in its default messages. */
export function translateValidationMessage(message: string): string {
  const language = currentLanguage();
  const exact = translateText(message, language);
  if (language === 'en' || exact !== message) return exact;

  if (/ must be an email$/.test(message)) return 'Zadejte platnou e-mailovou adresu.';
  if (/ must be a string$/.test(message)) return 'Zadejte textovou hodnotu.';
  if (/ must be an integer number$/.test(message)) return 'Zadejte celé číslo.';
  if (/ must be a number conforming to the specified constraints$/.test(message))
    return 'Zadejte platné číslo.';
  if (/ should not be empty$/.test(message)) return 'Vyplňte tento údaj.';
  if (/ must be a UUID$/.test(message)) return 'Zadejte platný identifikátor.';
  if (/ must be a valid ISO 8601 date string$/.test(message)) return 'Zadejte platné datum.';
  if (/ must be (one of the following values|a valid enum value)/.test(message))
    return 'Vyberte platnou hodnotu.';

  const minimumLength = / must be longer than or equal to (\d+) characters$/.exec(message);
  if (minimumLength) return `Zadejte alespoň ${minimumLength[1]} znaků.`;
  const maximumLength = / must be shorter than or equal to (\d+) characters$/.exec(message);
  if (maximumLength) return `Zadejte nejvýše ${maximumLength[1]} znaků.`;
  const minimum = / must not be less than (-?[\d.]+)$/.exec(message);
  if (minimum) return `Hodnota musí být alespoň ${minimum[1]}.`;
  const maximum = / must not be greater than (-?[\d.]+)$/.exec(message);
  if (maximum) return `Hodnota nesmí překročit ${maximum[1]}.`;
  return message;
}
