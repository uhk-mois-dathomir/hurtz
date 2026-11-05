# Backend: galerie, rezervace a evidence plateb

Všechny REST cesty mají prefix `/api`. Administrátorské cesty vyžadují přihlášeného uživatele s rolí `ADMIN` a existující ochranu Origin pro zápisy.

## Galerie vozidla

- `GET /api/vehicles/:id/images`: veřejná galerie dostupného vozidla.
- `GET /api/fleet/:id/images`: administrátorská galerie, také pro neaktivní auta.
- `PUT /api/fleet/:id/images`: administrátor nahradí kompletní galerii v jedné transakci.

```json
{
  "images": [
    { "url": "https://example.com/auto-zepredu.jpg", "description": "Pohled zepředu" },
    { "url": "https://example.com/interier.jpg", "description": "Interiér" }
  ]
}
```

Odpověď je pole objektů `{ id, url, description, position }`. Pořadí určuje vstupní pole; první obrázek má `position: 0` a slouží jako titulní. Maximum je 20 obrázků, prázdné pole galerii vymaže. Při nahrazení vznikají nová ID. URL musí být absolutní HTTP/HTTPS adresy bez přihlašovacích údajů, nejvýše 2048 znaků. Popis je neprázdný a nejvýše 240 znaků. Backend obrázky nestahuje ani neukládá soubory. Frontend načítá galerii samostatně; hlavní seznam aut tím nemění svůj formát.

## Cena pronájmu

Vozidlo má jedinou cenovou sazbu `dailyRate` a měnu `currency`. Nabídka
`POST /api/reservations/quote` používá počet účtovaných dnů `rentalDays`;
celková cena je `dailyRate × rentalDays`. Po vytvoření rezervace se do
`reservations` uchovává `dailyRateSnapshot`, `rentalDays`, `currency`
a `totalPrice`. Při změně data se zachovává původní sjednaná denní sazba.

Zrušeny jsou sazby za kilometry a pozdní vrácení. Vrácení auta stále
eviduje tachometr, stav paliva a poznámky, ale nevytváří další platební
položky. Původní tabulky `reservation_charges`, `deposit_applications` a
`reservation_amendments` jsou odstraněny; datumové změny dál zaznamenává
audit `change_reservation`.

## Platby

`POST /api/payments` přijímá pouze `kind: "RENTAL"` a příslušnou
částku. `PATCH /api/payments/:id/status` potvrdí nebo zamítne platbu;
`POST /api/payments/:id/refunds` zapisuje refundaci. Endpoint
`GET /api/payments/reservations/:id/statement` vrací `baseRent`,
`totalDue`, `rentalPaid`, `rentalRemaining` a měnu. Evidují se pouze platby nájemného a vratky; historické záznamy odstranila migrace.

## Řidičský průkaz

Zákazník uvede číslo, platnost a kategorie průkazu přes
`PATCH /api/customers/me`. Při převzetí auta se kontroluje platné
oprávnění skupiny B. Zákaznický profil už nemá pole
`driverLicenseVerifiedAt` a `driverLicenseVerifiedBy`, takže neexistuje
samostatné ruční potvrzení administrátorem. Soukromý historický snapshot
údajů při předání zůstává přístupný přes administrátorský endpoint
`GET /api/reservations/admin/:id/driver-verification`.

## Migrace

Po původních migracích následuje
`1791680401000-RemoveLegacyRentalFees`. Nezasahuje do historie starých
migračních souborů, odstraní však výše uvedené tabulky, sazby vozidla,
související snapshoty rezervací a pole ověření průkazu. Před použitím nad
existující databází vytvořte zálohu: změna je ztrátová a migrace `down`
není k dispozici. Aplikace migruje při startu; ručně lze použít
`pnpm db:migrate`.

## Datum narození zákazníka

`PATCH /api/customers/me` přijímá volitelné `dateOfBirth` ve formátu `YYYY-MM-DD`, například `2000-05-20`. `GET /api/customers/me` jej vrací jako datum nebo `null`. Hodnota `null` datum smaže. API i databáze odmítají datum v budoucnosti; hranice dne se zde počítá v UTC. Datum narození samo o sobě nezavádí minimální věk řidiče.

## Číslo rezervace

Odpovědi rezervací obsahují `reservationNumber`, například `HZ-100000`. Generuje jej databázová sekvence, je unikátní a po vytvoření neměnné. UUID nadále slouží pro URL, vazby a autorizaci; znalost čísla rezervace nedává přístup k cizí rezervaci. Migrace přidělí čísla také existujícím rezervacím. Čísla nemusí být bez mezer ani odpovídat pořadí dokončení transakcí.

## Otevírací doba poboček

`POST /api/branches` a `PATCH /api/branches/:name` přijímají `timeZone` (výchozí `Europe/Prague`) a `openingHours`. Obě hodnoty vrací i seznam poboček. Ukázka pondělí s polední přestávkou:

```json
{
  "timeZone": "Europe/Prague",
  "openingHours": [
    { "dayOfWeek": 1, "opensAt": "08:00", "closesAt": "12:00" },
    { "dayOfWeek": 1, "opensAt": "13:00", "closesAt": "18:00" }
  ]
}
```

Dny jsou číslované 1 = pondělí až 7 = neděle. Bez intervalu pro daný den je zavřeno. `null` znamená provoz bez časového omezení a zachovává dosavadní chování existujících poboček; `[]` znamená zavřeno celý týden. Interval zahrnuje čas otevření a nezahrnuje čas zavření. Nejvýše lze zadat 42 intervalů, nesmějí se překrývat. Čas `24:00` je dovolený jen pro zavření. Noční provoz rozdělte na dva dny. Časové pásmo zohledňuje letní čas. Svátky a výjimky pro konkrétní datum nejsou součástí tohoto týdenního rozvrhu.

Cenové nabídky, rezervace a změny termínu ověřují otevírací dobu příslušných poboček. Databázový trigger chrání také přímé zápisy plánovaných termínů. Při skutečném vyzvednutí se kontroluje aktuální otevírací doba. Demo pobočky mají v sobotu i v neděli otevřeno 09:00–13:00.

### Vrácení mimo otevírací dobu

Správce může přes `POST /api/branches` nebo `PATCH /api/branches/:name` nastavit `afterHoursReturnInstructions`. Do veřejných pokynů patří místo pro zaparkování a umístění zabezpečené schránky na klíče. Po nastavení lze pro tuto pobočku sjednat vrácení i mimo otevírací dobu, včetně prodloužení běžící výpůjčky před jejím koncem. Podmínky pro vyzvednutí se řídí otevírací dobou pobočky.

Pokyny vrací seznam poboček i nástroj MCP `get_rental_instructions`. Správce po převzetí a kontrole vozidla použije stávající evidenci vrácení, která uloží stav tachometru a dokončí výpůjčku. Hodnota `null` vypne sjednávání dalších vrácení mimo otevírací dobu.

## Kontrola shody entit a databáze

Migraci `AddAfterHoursReturns` aplikujte pomocí `pnpm db:migrate`. U již založených demo poboček přidá neděli, pokud mají původní rozvrh. Automatickou synchronizaci schématu ponechte vypnutou; databázové funkce, sekvence a triggery vznikají přes migrace.

`pnpm db:schema:check` porovná připojenou databázi s TypeORM metadaty: sloupce, výchozí hodnoty, cizí klíče, indexy a pravidla `CHECK` / `EXCLUDE`. Kontroluje také existenci indexů spravovaných SQL migracemi a výrazy omezení normalizuje přes PostgreSQL v dočasných tabulkách, které se následně zahodí. Triggery a funkce ověřují integrační testy; TypeORM pro ně nemá odpovídající dekorátory.

Pro izolované integrační testy nejprve spusťte `pnpm db:test:prepare`, potom `DB_NAME=hurtz_test HURTZ_E2E_ALLOW_DESTRUCTIVE_TESTS=true pnpm test:e2e`. Testy mění pouze vyhrazenou testovací databázi. Shoda entit se schématem je rovněž součástí těchto testů.

## Demo data – Hradec Králové

Dvě **fiktivní** pobočky autopůjčovny Hurtz (Kukleny, Moravské Předměstí)
a 34 fiktivních vozidel. Adresy a GPS jsou pouze orientační demo lokality;
nejde o skutečná výdejní místa. VIN a registrační značky jsou syntetické.

Při startu backendu v `NODE_ENV=development` nejdřív doběhne připojení k PostgreSQL a všechny migrace, potom se jednou vloží demo data. Až poté backend začne přijímat požadavky. V režimech `test` a `production` se demo data automaticky nevkládají. Ručně lze z kořene spustit:

```sh
pnpm db:init
pnpm db:seed
```

Seed vytváří 17 aut v každé pobočce: 30 dostupných, dvě v údržbě a dvě
neaktivní. Žádná auta nejsou označena jako pronajatá bez rezervace.
Nastavuje otevírací dobu (po–pá 08:00–18:00, so 09:00–13:00, ne zavřeno),
denní nájemné a měnu. Nově vytvořená auta mají událost `VEHICLE_CREATED`.

Úspěšné dokončení se uloží do tabulky `database_seeds` ve stejné transakci
jako pobočky, auta a jejich historie. Každý další start i `pnpm db:seed`
seed přeskočí, také po smazání auta nebo ruční změně pobočky. Při chybě
se vrátí zpět data i záznam dokončení, takže další start může seed zopakovat.
Dokončení je vázané na databázi a přežije restart backendu i PostgreSQL.

Při prvním běhu se zachovají existující demo data a ověří jejich původ.
Při konfliktu UUID či VIN/SPZ se celá transakce vrátí zpět.
Současná spuštění seedu serializuje databázový advisory lock.
Ruční příkaz nejdřív aplikuje migrace; v `NODE_ENV=production` se odmítne spustit.

## Výpadky externí služby počasí

Počasí je doplňková integrace. Start aplikace, health check, vyhledávání aut,
rezervace ani MCP nečekají na dostupnost Open-Meteo.
`GET /api/weather/forecast` má časový limit `WEATHER_TIMEOUT_MS` (výchozí 5000 ms)
včetně čtení těla odpovědi. Síťové chyby, timeout, HTTP chyby, chybný JSON
nebo neúplná data od poskytovatele se ošetří bez obecné chyby 500.

Čerstvá předpověď se uchovává `WEATHER_CACHE_TTL_SECONDS` (výchozí 600 s).
Při výpadku lze použít poslední předpověď ještě po dobu
`WEATHER_STALE_TTL_SECONDS` od vypršení čerstvé cache (výchozí 3600 s).
Odpověď obsahuje `isStale: true` a původní čas načtení `fetchedAt`;
čerstvá odpověď má `isStale: false`. Starší data nesmí UI prezentovat jako
aktuální. Pokud cache chybí nebo je příliš stará, pouze endpoint počasí vrátí
503 ve formátu Problem Details. Ostatní funkce zůstanou dostupné.

Souběžné požadavky pro stejnou polohu sdílejí jedno volání poskytovatele.
Po výpadku se nové pokusy na 30 sekund pozastaví; potom se poskytovatel
znovu zkusí. Cache a tato prodleva jsou lokální pro jednu instanci backendu.
Chování ověřují unit testy a HTTP integrační test s lokálním poskytovatelem,
který přestane odpovídat úspěšně.

## TypeScript toolchain

Backend i frontend používají TypeScript `~6.0.3`; lockfile zajišťuje stejnou verzi při instalaci. Backend zachovává CommonJS a původní rozlišování modulů `node` kvůli stávajícím importům a spouštění přes `ts-node`. Volba `ignoreDeprecations: "6.0"` potlačuje upozornění na toto zastarávající rozlišování, nikoli typové chyby. Před přechodem na TypeScript 7 bude nutné rozlišování modulů migrovat a znovu ověřit CLI, testy i start aplikace. Explicitní `rootDir: "./src"` zachovává vstupní bod sestavení `dist/main.js`.
