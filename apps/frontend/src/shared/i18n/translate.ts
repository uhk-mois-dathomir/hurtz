import { useLanguage } from './language';
import { csText } from './texts';
/** Translate UI copy through the application language context. */
export function useT(): (english: string) => string {
  const { language } = useLanguage();
  return (english: string) => language === 'cs' ? (csText[english] ?? english) : english;
}
export function translateText(english: string, language: 'cs' | 'en'): string {
  return language === 'cs' ? (csText[english] ?? english) : english;
}
