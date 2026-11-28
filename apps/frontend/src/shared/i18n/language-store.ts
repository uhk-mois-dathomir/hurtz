export type Language = 'cs' | 'en';

const listeners = new Set<() => void>();

function readLanguage(): Language {
  try {
    return localStorage.getItem('hurtz-language') === 'en' ? 'en' : 'cs';
  } catch {
    return 'cs';
  }
}

let language = readLanguage();

export function currentLanguage(): Language {
  return language;
}

export function subscribeLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function persistLanguage(value: Language): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = value;
    document.title = value === 'cs' ? 'HURTZ · Autopůjčovna' : 'HURTZ · Car rental';
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute(
        'content',
        value === 'cs'
          ? 'Hurtz autopůjčovna. Vyberte si vůz, ověřte dostupnost a rezervujte online.'
          : 'Hurtz car rental. Choose a vehicle, check availability and book online.',
      );
    document.cookie = `hurtz-language=${value}; Path=/; SameSite=Lax; Max-Age=31536000`;
  }
  try {
    localStorage.setItem('hurtz-language', value);
  } catch {
    // The language switch still works when browser storage is unavailable.
  }
}

export function setLanguage(value: Language): void {
  language = value;
  persistLanguage(value);
  for (const listener of listeners) listener();
}
