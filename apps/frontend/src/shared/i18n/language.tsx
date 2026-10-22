import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
export type Language = 'cs' | 'en';
const dictionary = {
 cs: { cars: 'Auta', reservations: 'Moje rezervace', profile: 'Profil řidiče', dashboard: 'Přehled', bookings: 'Rezervace', overdue: 'Po termínu', fleet: 'Vozový park', branches: 'Pobočky', audit: 'Audit', signIn: 'Přihlásit se', account: 'Účet', navigation: 'Hlavní navigace', notFound: 'Stránka nenalezena', notFoundBody: 'Tato adresa neodpovídá žádné stránce.', back: 'Zpět na auta', loading: 'Načítání…' },
 en: { cars: 'Cars', reservations: 'My reservations', profile: 'Driver profile', dashboard: 'Dashboard', bookings: 'Bookings', overdue: 'Overdue', fleet: 'Fleet', branches: 'Branches', audit: 'Audit', signIn: 'Sign in', account: 'Account', navigation: 'Main navigation', notFound: 'Page not found', notFoundBody: 'The address does not match any part of the application.', back: 'Back to car search', loading: 'Loading…' },
};
type Key = keyof typeof dictionary.en;
const Context = createContext<{ language: Language; setLanguage: (value: Language) => void } | null>(null);
function initial(): Language { try { return localStorage.getItem('hurtz-language') === 'en' ? 'en' : 'cs'; } catch { return 'cs'; } }
export function LanguageProvider({ children }: { children: ReactNode }) {
 const [language, setLanguage] = useState<Language>(initial);
 useEffect(() => { document.documentElement.lang = language; try { localStorage.setItem('hurtz-language', language); } catch { /* storage unavailable */ } }, [language]);
 return <Context.Provider value={{ language, setLanguage }}>{children}</Context.Provider>;
}
export function useLanguage() {
 const state = useContext(Context);
 if (!state) throw new Error('LanguageProvider missing');
 return { ...state, t: (key: Key) => dictionary[state.language][key] };
}
export function currentLanguage(): Language { return typeof document !== 'undefined' && document.documentElement.lang === 'en' ? 'en' : 'cs'; }
