import { currentLanguage } from '../i18n/language-store';
export interface LocalizableProblem {
  readonly code?: string;
  readonly detail: string;
  readonly params?: Readonly<Record<string, string | number | boolean>>;
}
export function localizedError(problem: LocalizableProblem): string {
  const cs = currentLanguage() === 'cs';
  if (cs && problem.code === 'DROPOFF_NOT_ENABLED')
    return 'Pobočka aktuálně nepovoluje samoobslužné odevzdání. Kontaktujte obsluhu.';
  if (cs && problem.code === 'DROPOFF_REQUIRES_ACTIVE_RENTAL')
    return 'Odevzdání lze nahlásit pouze u probíhajícího pronájmu po vyzvednutí vozidla.';
  if (cs && problem.code === 'REFUND_VOID_SOURCE_INVALID')
    return 'Stornovat lze pouze zaevidovanou uhrazenou vratku.';
  if (cs && problem.code === 'REFUND_VOID_EXCEEDS_TOTAL')
    return 'Tato vratka už byla dorovnána jinou platbou. Jejím stornem by vznikl přeplatek.';
  const p = problem.params ?? {};
  const money = (cents: unknown) =>
    typeof cents === 'number' && typeof p.currency === 'string' && /^[A-Za-z]{3}$/.test(p.currency)
      ? new Intl.NumberFormat(cs ? 'cs-CZ' : 'en-GB', {
          style: 'currency',
          currency: p.currency,
        }).format(cents / 100)
      : null;
  const requested = money(p.requestedCents),
    remaining = money(p.remainingCents);
  if (requested && remaining && problem.code === 'PAYMENT_EXCEEDS_REMAINING')
    return cs
      ? `Platba ${requested} překračuje zbývající částku ${remaining}. Zadejte nižší částku.`
      : problem.detail;
  if (requested && remaining && problem.code === 'REFUND_EXCEEDS_REMAINING')
    return cs
      ? `Vrácení částky ${requested} překračuje zbývající částku ${remaining}.`
      : problem.detail;
  if (
    (problem.code === 'PICKUP_TOO_EARLY' || problem.code === 'PICKUP_TOO_LATE') &&
    ((typeof p.scheduledPickupDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(p.scheduledPickupDate)) ||
      (typeof p.plannedStartAt === 'string' &&
        Number.isFinite(new Date(p.plannedStartAt).getTime())))
  ) {
    const rawDate =
      typeof p.scheduledPickupDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.scheduledPickupDate)
        ? new Date(`${p.scheduledPickupDate}T12:00:00`)
        : new Date(String(p.plannedStartAt));
    const date = new Intl.DateTimeFormat(cs ? 'cs-CZ' : 'en-GB', {
      dateStyle: 'medium',
    }).format(rawDate);
    if (problem.code === 'PICKUP_TOO_LATE') {
      return cs
        ? `Plánovaný den předání (${date}) již uplynul. Označte rezervaci jako nevyzvednutou nebo ji zrušte a vytvořte novou.`
        : problem.detail;
    }
    return cs
      ? `Vozidlo lze předat pouze v den plánovaného začátku pronájmu (${date}). Nejprve změňte termín rezervace.`
      : problem.detail;
  }
  const translations: Record<string, string> = {
    RESERVATION_DATE_CONFLICT:
      'Zvolený nový termín koliduje s jinou rezervací nebo servisem vozidla.',
    RESERVATION_NOT_FOUND: 'Rezervace nebyla nalezena.',
    RESERVATION_CHANGE_NOT_ALLOWED:
      'Lze změnit pouze budoucí rezervaci nebo právě probíhající pronájem.',
    RESERVATION_ONLY_EXTENSION_ALLOWED: 'Po předání vozidla lze změnit pouze prodloužení pronájmu.',
    RESERVATION_DATES_UNCHANGED: 'Zadejte jiný termín pronájmu než dosavadní.',
    RESERVATION_VEHICLE_UNAVAILABLE: 'Vozidlo není v požadovaném termínu dostupné.',
    RESERVATION_PICKUP_BRANCH_CHANGED:
      'Zvolená změna termínu neodpovídá plánované pobočce předání.',
    RESERVATION_BRANCH_ITINERARY_CONFLICT:
      'Změna termínu koliduje s plánovaným pohybem vozidla mezi pobočkami.',
    RESERVATION_PRICE_LIMIT: 'Cena pronájmu přesahuje povolený limit.',
    MAINTENANCE_BLOCK_NOT_FOUND: 'Servisní blokace nebyla nalezena.',
    MAINTENANCE_START_IN_PAST: 'Začátek plánovaného servisu musí být v budoucnosti.',
    MAINTENANCE_REASON_REQUIRED: 'Zadejte důvod servisní blokace.',
    MAINTENANCE_BLOCK_OVERLAP: 'Plánovaný servis se překrývá s jinou servisní blokací.',
    RESERVATION_FILTER_DATES_INVALID: 'Datum konce filtru nesmí být před datem začátku.',
    PICKUP_REQUIRES_CONFIRMED_RESERVATION: 'Předat lze pouze vozidlo u potvrzené rezervace.',
    PICKUP_ALREADY_COMPLETED: 'Vozidlo již bylo u této rezervace předáno.',
    PICKUP_AFTER_RENTAL_END: 'Vozidlo nelze předat po plánovaném konci pronájmu.',
    RETURN_REQUIRES_ACTIVE_RENTAL: 'Převzít lze pouze vozidlo z aktivního pronájmu.',
    RETURN_REQUIRES_PICKUP: 'Vozidlo dosud nebylo předáno zákazníkovi.',
    RETURN_ALREADY_COMPLETED: 'Vozidlo již bylo vráceno.',
    RETURN_ODOMETER_BELOW_PICKUP: 'Stav tachometru při vrácení nesmí být nižší než při předání.',
    RESERVATION_CANCELLATION_REASON_INVALID: 'Důvod zrušení musí obsahovat 1 až 500 znaků.',
    NO_SHOW_REQUIRES_CONFIRMED: 'Jako nevyzvednutou lze označit pouze potvrzenou rezervaci.',
    NO_SHOW_ALREADY_PICKED_UP: 'Předanou rezervaci nelze označit jako nevyzvednutou.',
    NO_SHOW_TOO_EARLY: 'Nevyzvednutí lze označit až po plánovaném termínu předání.',
    RESERVATION_OVERLAP: 'Vozidlo má v požadovaném termínu jinou rezervaci. Vyberte jiný termín.',
    RESERVATION_MAINTENANCE_CONFLICT: 'Vozidlo je ve vybraném termínu blokované kvůli servisu.',
    RESERVATION_BRANCH_CONFLICT: 'Pobočka předání nebo vrácení neodpovídá jiné návazné rezervaci.',
    RESERVATION_INVALID_DATES: 'Zadejte platný začátek a konec rezervace.',
    MAINTENANCE_RESERVATION_OVERLAP: 'Plánovaný servis zasahuje do potvrzené rezervace.',
    RESERVATION_CANCELLATION_CLOSED: 'Uzavřenou rezervaci již nelze zrušit.',
    RESERVATION_CANCELLATION_PICKED_UP: 'Rezervaci po předání vozidla již nelze zrušit.',
    RESERVATION_CANCELLATION_TOO_LATE: 'Rezervaci již nelze zrušit po plánovaném termínu předání.',
    FLEET_IDENTIFIERS_LOCKED:
      'VIN a registrační značku nelze měnit u vozidla s aktivními nebo budoucími pronájmy.',
    FLEET_SPECIFICATIONS_LOCKED:
      'Parametry vozidla nelze měnit během aktivní nebo budoucí rezervace.',
    FLEET_BRANCH_LOCKED: 'Vozidlu s aktivními nebo budoucími rezervacemi nelze změnit pobočku.',
    FLEET_HAS_ACTIVE_RESERVATIONS:
      'Vozidlo má aktivní nebo budoucí potvrzenou rezervaci; požadovaná změna stavu není možná.',
    BRANCH_NOT_FOUND: 'Pobočka nebyla nalezena.',
    BRANCH_NAME_REQUIRED: 'Název pobočky nesmí být prázdný.',
    BRANCH_HAS_RESERVATIONS:
      'Pobočku nelze deaktivovat, dokud má probíhající nebo budoucí rezervace.',
    VEHICLE_NOT_FOUND: 'Vozidlo nebylo nalezeno.',
    VEHICLE_NOT_READY_FOR_PICKUP: 'Vozidlo není připravené k předání. Zkontrolujte jeho stav.',
    VEHICLE_WRONG_PICKUP_BRANCH: 'Vozidlo se nenachází na plánované pobočce předání.',
    VEHICLE_PICKUP_ODOMETER_DECREASE:
      'Stav tachometru při předání nesmí být nižší než poslední záznam.',
    VEHICLE_NOT_RENTED: 'Vozidlo není aktuálně pronajaté.',
    VEHICLE_RETURN_ODOMETER_DECREASE:
      'Stav tachometru při vrácení nesmí být nižší než poslední záznam.',
    PAYMENT_EXCEEDS_REMAINING: 'Platba překračuje zbývající částku. Obnovte přehled plateb.',
    REFUND_EXCEEDS_REMAINING: 'Vrácení překračuje zbývající uhrazenou částku.',
    PICKUP_TOO_EARLY:
      'Na předání vozidla je příliš brzy. Předání je možné pouze v den plánovaného začátku pronájmu — nejprve změňte termín rezervace.',
    PICKUP_TOO_LATE:
      'Plánovaný den předání již uplynul. Označte rezervaci jako nevyzvednutou nebo ji zrušte a vytvořte novou.',
    PAYMENT_RESERVATION_CLOSED: 'U zrušené nebo nevyzvednuté rezervace nelze přijmout platbu.',
    PAYMENT_NOT_FOUND: 'Platba nebyla nalezena.',
    CARD_SIMULATION_DISABLED: 'Platby kartou probíhají přes platební bránu Stripe.',
    CARD_GATEWAY_NOT_CONFIGURED: 'Platební brána pro karty není nastavena.',
    CHECKOUT_SESSION_NOT_FOUND: 'Platbu se u platební brány nepodařilo dohledat.',
    CHECKOUT_SESSION_CLOSED: 'Platební stránka už není dostupná. Zahajte platbu znovu.',
    PAYMENT_CURRENCY_UNSUPPORTED: 'V této měně nelze kartou platit.',
    PAYMENT_GATEWAY_UNAVAILABLE: 'Platební brána je momentálně nedostupná. Zkuste to později.',
    PAYMENT_GATEWAY_ERROR: 'Platební brána požadavek odmítla. Zkuste to prosím znovu.',
    PAYMENT_GATEWAY_INVALID_RESPONSE: 'Platební brána vrátila neplatná data.',
    PAYMENT_GATEWAY_NOT_FOUND: 'Platební brána tuto platbu nezná.',
    PAYMENT_AMOUNT_CHANGED: 'Částka k úhradě se změnila. Zkontrolujte aktuální zůstatek.',
    REFUND_VOID_GATEWAY: 'Vratku odeslanou na kartu přes platební bránu nelze stornovat.',
    HANDOVER_REPORT_ALREADY_SUBMITTED: 'Protokol k tomuto předání už byl odeslán.',
    HANDOVER_REPORT_NOTES_REQUIRED:
      'Ke každé nezaškrtnuté položce kontroly popište, co jste zjistili.',
    HANDOVER_REPORT_REQUIRES_PICKUP: 'Vozidlo zatím nebylo předáno.',
    HANDOVER_REPORT_WINDOW_CLOSED: 'Protokol lze odeslat do 24 hodin od předání vozidla.',
    PAYMENT_ALREADY_PROCESSED: 'Stav již zpracované platby nelze změnit.',
    PAYMENT_REFUND_SOURCE_INVALID: 'Vrátit lze pouze již uhrazenou platbu za pronájem.',
    PAYMENT_INVALID_AMOUNT: 'Částka musí být kladná a mít nejvýše dvě desetinná místa.',
    CUSTOMER_ACCOUNT_REQUIRED_FOR_PICKUP:
      'Pro předání vozidla musí být zákazník s platným řidičským průkazem.',
    CUSTOMER_NOT_FOUND: 'Zákazník nebyl nalezen.',
    AUTH_SESSION_REQUIRED: 'Pro pokračování se přihlaste.',
    RESERVATION_INVALID_DATE_RANGE: 'Konec pronájmu musí být po jeho začátku.',
    RESERVATION_START_IN_PAST: 'Začátek rezervace musí být v budoucnosti.',
    RESERVATION_START_TOO_FAR: 'Začátek rezervace je příliš daleko v budoucnosti.',
    RESERVATION_TOO_LONG: 'Pronájem přesahuje maximální povolenou délku.',
    SERVICE_HISTORY_CONFLICT:
      'Servisní záznam koliduje s historií vozidla nebo naplánovaným servisem.',
    WEATHER_PROVIDER_UNAVAILABLE: 'Poskytovatel předpovědi počasí je momentálně nedostupný.',
    WEATHER_PROVIDER_ERROR: 'Služba počasí vrátila chybu. Zkuste to prosím později.',
    WEATHER_PROVIDER_INVALID_RESPONSE: 'Služba počasí vrátila neplatná data.',
    WEATHER_PROVIDER_UNREADABLE_RESPONSE: 'Odpověď služby počasí se nepodařilo načíst.',
    WEATHER_PROVIDER_INCOMPLETE_RESPONSE: 'Služba počasí vrátila neúplné údaje.',
    WEATHER_FORECAST_UNAVAILABLE: 'Předpověď počasí je dočasně nedostupná.',
    RESERVATION_QUOTE_CHANGED:
      'Podmínky rezervace se změnily. Zkontrolujte a potvrďte novou cenovou nabídku.',
    BRANCH_TOO_MANY_OPENING_PERIODS: 'Otevírací doba může obsahovat nejvýše 42 intervalů.',
    BRANCH_INVALID_OPENING_PERIOD: 'Zadejte platný den a čas otevření a zavření.',
    BRANCH_OPENING_PERIODS_OVERLAP: 'Intervaly otevírací doby se překrývají.',
    BRANCH_CLOSED_AT_HANDOVER: 'Pobočka je ve vybraném čase předání nebo vrácení zavřená.',
    SERVICE_COMPLETION_TIME_INVALID:
      'Čas dokončení servisu musí být platný a nesmí být v budoucnosti.',
    SERVICE_VEHICLE_RENTED: 'Nelze zaznamenat dokončený servis, dokud je vozidlo pronajaté.',
    SERVICE_COMPLETION_BEFORE_START: 'Dokončení servisu nesmí předcházet jeho plánovanému začátku.',
    RESERVATION_PREVIOUS_RENTAL_OVERDUE: 'Vozidlo je stále v nevráceném pronájmu po termínu.',
    RESERVATION_PICKUP_BRANCH_MISMATCH: 'Pobočka předání neodpovídá plánovanému umístění vozidla.',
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
    VALIDATION_FAILED: 'Zkontrolujte zadané údaje.',
    AUTH_REQUIRED: 'Pro pokračování se přihlaste.',
    FORBIDDEN: 'K této operaci nemáte oprávnění.',
    NOT_FOUND: 'Záznam nebyl nalezen.',
    RATE_LIMITED: 'Příliš mnoho požadavků. Zkuste to později.',
    MCP_REQUEST_FAILED: 'Nepodařilo se dokončit požadavek asistenta. Zkuste akci znovu.',
    INTERNAL_ERROR: 'Došlo k neočekávané chybě serveru.',
  };
  if (problem.code === 'INTERNAL_ERROR')
    return cs ? 'Došlo k neočekávané chybě serveru.' : 'An unexpected server error occurred.';
  if (!cs) return problem.detail;
  const translated = problem.code ? translations[problem.code] : undefined;
  if (translated !== undefined) return translated;
  // Unknown backend error details may include data or English text. Never display
  // them as Czech UI; preserve the original detail for English clients and logs.
  const fallback: Record<string, string> = {
    BAD_REQUEST: 'Zkontrolujte zadané údaje.',
    CONFLICT: 'Operaci nelze provést v aktuálním stavu. Zkontrolujte údaje nebo obnovte stránku.',
    UNAUTHORIZED: 'Pro pokračování se přihlaste.',
    AUTH_REQUIRED: 'Pro pokračování se přihlaste.',
    FORBIDDEN: 'K této operaci nemáte oprávnění.',
    NOT_FOUND: 'Požadovaný záznam nebyl nalezen.',
    RATE_LIMITED: 'Příliš mnoho požadavků. Zkuste to znovu později.',
    SERVICE_UNAVAILABLE: 'Služba je dočasně nedostupná.',
  };
  return (
    (problem.code ? fallback[problem.code] : undefined) ??
    'Požadavek se nepodařilo dokončit. Zkuste to znovu nebo kontaktujte podporu.'
  );
}
