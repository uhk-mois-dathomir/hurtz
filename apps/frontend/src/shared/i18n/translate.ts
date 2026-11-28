import { useLanguage } from './language';
import type { Language } from './language-store';
import { translateValidationPattern } from './validation-patterns';
import { csText } from './texts';

/** Translate a label or validation message when the user changes language. */
export function translateText(english: string, language: Language): string {
  if (language === 'en') return english;
  const exact = csText[english];
  if (exact !== undefined) return exact;
  const trimmed = english.trim();
  const normalized = csText[trimmed];
  if (normalized !== undefined) return normalized;
  if (english.includes('; '))
    return english
      .split('; ')
      .map((message) => translateText(message, language))
      .join('; ');
  return translateValidationPattern(english, language) ?? english;
}

export function useT(): (english: string) => string {
  const { language } = useLanguage();
  return (english: string) => translateText(english, language);
}
