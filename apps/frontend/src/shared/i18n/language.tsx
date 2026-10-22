import { useSyncExternalStore } from 'react';
import { currentLanguage, setLanguage, subscribeLanguage } from './language-store';

const dictionary = {
  cs: {
    cars: 'Auta',
    reservations: 'Moje rezervace',
    profile: 'Profil řidiče',
    dashboard: 'Přehled',
    bookings: 'Rezervace',
    overdue: 'Po termínu',
    fleet: 'Vozový park',
    branches: 'Pobočky',
    audit: 'Audit',
    signIn: 'Přihlásit se',
    account: 'Účet',
    navigation: 'Hlavní navigace',
    notFound: 'Stránka nenalezena',
    notFoundBody: 'Tato adresa neodpovídá žádné stránce.',
    back: 'Zpět na auta',
    loading: 'Načítání…',
  },
  en: {
    cars: 'Cars',
    reservations: 'My reservations',
    profile: 'Driver profile',
    dashboard: 'Dashboard',
    bookings: 'Bookings',
    overdue: 'Overdue',
    fleet: 'Fleet',
    branches: 'Branches',
    audit: 'Audit',
    signIn: 'Sign in',
    account: 'Account',
    navigation: 'Main navigation',
    notFound: 'Page not found',
    notFoundBody: 'The address does not match any part of the application.',
    back: 'Back to car search',
    loading: 'Loading…',
  },
};
type Key = keyof typeof dictionary.en;

export function useLanguage() {
  const language = useSyncExternalStore(subscribeLanguage, currentLanguage);
  return { language, setLanguage, t: (key: Key) => dictionary[language][key] };
}
