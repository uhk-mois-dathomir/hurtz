import { currentLanguage } from '../i18n/language';
export interface LocalizableProblem { readonly code?: string; readonly detail: string; readonly params?: Readonly<Record<string, string | number | boolean>> }
export function localizedError(problem: LocalizableProblem): string {
 const cs = currentLanguage() === 'cs';
 const p = problem.params ?? {};
 const money = (cents: unknown) => typeof cents === 'number' && typeof p.currency === 'string'
  ? new Intl.NumberFormat(cs ? 'cs-CZ' : 'en-GB', { style: 'currency', currency: p.currency }).format(cents / 100) : null;
 const requested = money(p.requestedCents), remaining = money(p.remainingCents);
 if (requested && remaining && problem.code === 'PAYMENT_EXCEEDS_REMAINING')
  return cs ? `Platba ${requested} překračuje zbývající částku ${remaining}. Zadejte nižší částku.` : problem.detail;
 if (requested && remaining && problem.code === 'REFUND_EXCEEDS_REMAINING')
  return cs ? `Vrácení částky ${requested} překračuje zbývající částku ${remaining}.` : problem.detail;
 if (problem.code === 'PICKUP_TOO_EARLY' && typeof p.maxHours === 'number' && typeof p.plannedStartAt === 'string') {
  const date = new Intl.DateTimeFormat(cs ? 'cs-CZ' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(p.plannedStartAt));
  return cs ? `Vozidlo lze předat nejvýše ${p.maxHours} hodin před plánovaným začátkem (${date}).` : problem.detail;
 }
 const translations: Record<string,string> = {
 BRANCH_TOO_MANY_OPENING_PERIODS: 'Otevírací doba může obsahovat nejvýše 42 intervalů.',
 BRANCH_INVALID_OPENING_PERIOD: 'Zadejte platný den a čas otevření a zavření.',
 BRANCH_OPENING_PERIODS_OVERLAP: 'Intervaly otevírací doby se překrývají.',
 BRANCH_CLOSED_AT_HANDOVER: 'Pobočka je ve vybraném čase předání nebo vrácení zavřená.',
 SERVICE_COMPLETION_TIME_INVALID: 'Čas dokončení servisu musí být platný a nesmí být v budoucnosti.',
 SERVICE_VEHICLE_RENTED: 'Nelze zaznamenat dokončený servis, dokud je vozidlo pronajaté.',
 SERVICE_COMPLETION_BEFORE_START: 'Dokončení servisu nesmí předcházet jeho plánovanému začátku.',
 RESERVATION_PREVIOUS_RENTAL_OVERDUE: 'Vozidlo je stále v nevráceném pronájmu po termínu.',
 RESERVATION_PICKUP_BRANCH_MISMATCH: 'Pobočka předání neodpovídá plánovanému umístění vozidla.',
 RESERVATION_INVALID_DATE_RANGE: 'Konec pronájmu musí být po jeho začátku.',
 RESERVATION_START_IN_PAST: 'Nová rezervace musí začínat v budoucnosti.',
 VEHICLE_RENTAL_STATUS_LOCKED: 'Stav pronájmu lze měnit pouze předáním a vrácením vozidla.',
 VEHICLE_ODOMETER_DECREASE: 'Stav tachometru nesmí být nižší než poslední evidovaná hodnota.',
 AUTH_EMAIL_EXISTS: 'Účet s touto e-mailovou adresou již existuje.',
 AUTH_INVALID_CREDENTIALS: 'Nesprávný e-mail nebo heslo.',
 AUTH_CURRENT_PASSWORD_INVALID: 'Aktuální heslo není správné.',
 CUSTOMER_LICENCE_REQUIRED: 'Pro předání vozidla je nutný platný řidičský průkaz skupiny B.',
 CUSTOMER_BIRTH_DATE_FUTURE: 'Datum narození nemůže být v budoucnosti.',
 CUSTOMER_LICENCE_NUMBER_REQUIRED: 'Nejprve zadejte číslo řidičského průkazu.',
 BRANCH_NOT_ACTIVE: 'Pobočka neexistuje nebo není aktivní.',
 BRANCH_NAME_EXISTS: 'Pobočka s tímto názvem již existuje.',
 VEHICLE_PLATE_EXISTS: 'Vozidlo s touto registrační značkou již existuje.',
 VEHICLE_VIN_EXISTS: 'Vozidlo s tímto VIN již existuje.',
 VEHICLE_ODOMETER_LOCKED: 'Stav tachometru pronajatého vozidla lze změnit při vrácení.',
 PICKUP_EARLY_RESERVATION_CONFLICT: 'Dřívější předání blokuje jiná rezervace.',
 PICKUP_EARLY_MAINTENANCE_CONFLICT: 'Dřívější předání blokuje plánovaný servis.',
 VALIDATION_FAILED: 'Zkontrolujte zadané údaje.', AUTH_REQUIRED: 'Pro pokračování se přihlaste.',
 FORBIDDEN: 'K této operaci nemáte oprávnění.', NOT_FOUND: 'Záznam nebyl nalezen.',
 RATE_LIMITED: 'Příliš mnoho požadavků. Zkuste to později.',
 INTERNAL_ERROR: 'Došlo k neočekávané chybě serveru.'
 };
 if (problem.code === 'INTERNAL_ERROR') return cs ? translations.INTERNAL_ERROR : 'An unexpected server error occurred.';
 return cs && problem.code && translations[problem.code] ? translations[problem.code] : problem.detail;
}
