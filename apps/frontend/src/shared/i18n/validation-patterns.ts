import type { Language } from './language-store';
export function translateValidationPattern(
  message: string,
  language: Language,
): string | undefined {
  if (language === 'en') return undefined;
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

  if (/ must be a valid time zone$/.test(message)) return 'Zadejte platné časové pásmo.';
  if (/ must be a boolean value$/.test(message)) return 'Vyberte ano nebo ne.';
  if (/ must be an array$/.test(message)) return 'Zadejte seznam hodnot.';
  if (/ must match .*regular expression$/.test(message)) return 'Údaj nemá požadovaný formát.';
  if (/^property .+ should not exist$/.test(message)) return 'Požadavek obsahuje nepovolený údaj.';
  const maxItems = / must contain no more than (\d+) elements$/.exec(message);
  if (maxItems) return `Seznam smí obsahovat nejvýše ${maxItems[1]} položek.`;
  const zodBound =
    /^(Too small|Too big): expected (string|number|array) to have (>=|<=)(\d+) (characters|items)$/.exec(
      message,
    );
  if (zodBound)
    return zodBound[1] === 'Too small'
      ? `Zadejte alespoň ${zodBound[4]} znaků nebo položek.`
      : `Zadejte nejvýše ${zodBound[4]} znaků nebo položek.`;
  if (/^Invalid (input|option|value|format)/.test(message)) return 'Zkontrolujte zadanou hodnotu.';
  if (/^Too (small|big):/.test(message)) return 'Hodnota je mimo povolený rozsah.';
  if (/\b(must|should) /.test(message)) return 'Zkontrolujte zadaný údaj.';
  return undefined;
}
