import { currentLanguage, type Language } from './language-store';
import { csText } from './texts';
import { translateValidationPattern } from './validation-patterns';
export function translateValidationMessage(
  message: string,
  language: Language = currentLanguage(),
): string {
  if (language === 'en') return message;
  return (
    csText[message] ?? translateValidationPattern(message, language) ?? 'Zkontrolujte zadaný údaj.'
  );
}
