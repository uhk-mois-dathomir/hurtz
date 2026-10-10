# Backend: fotografie, sjednané podmínky a automatické příplatky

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

## Nastavení sazeb auta

`POST /api/fleet` a `PATCH /api/fleet/:id` přijímají:

```json
{
  "includedKmPerDay": 300,
  "extraKmRate": 5.25,
  "lateReturnHourlyRate": 200
}
```

`includedKmPerDay` je celé číslo 0–1 000 000 nebo `null` pro neomezený nájezd. Sazby jsou nezáporné částky s nejvýše dvěma desetinnými místy, ve stejné měně jako auto. Nulová sazba daný příplatek vypíná. Výchozí hodnoty jsou `null`, `0`, `0`. Změny platí pro nové nabídky a rezervace.

## Sjednaná pravidla rezervace

Cenová nabídka i detail rezervace obsahují `includedKmSnapshot`, `extraKmRateSnapshot` a `lateReturnHourlyRateSnapshot`. Celkový limit kilometrů = denní limit × počet účtovaných dnů `rentalDays`. Kilometry se sdílejí přes celý pronájem; nepřepočítávají se podle skutečné délky ani počtu hodin. `null` znamená neomezené kilometry.

Pravidla jsou součástí `quoteFingerprint`. Po změně pravidel musí zákazník přijmout novou nabídku. Databáze chrání základní cenu, denní sazbu, měnu, počet dnů, kopii auta, sjednané pobočky/názvy a sazby příplatků před změnou. Samostatná existující ochrana nadále chrání sjednanou kauci. Úpravy vyúčtování se provádějí přes příplatky a jejich auditované stornování. Nová ochrana nemění současný mechanismus úprav plánovaného termínu v databázi.

## Automatické příplatky při vrácení

Při `PATCH /api/reservations/admin/:id/return` se zároveň s vrácením auta vytvoří:

- `MILEAGE`: max(0, vrácený tachometr − předaný tachometr − sjednaný limit) × sazba/km.
- `LATE_RETURN`: každá započatá hodina po `endAt` × hodinová sazba, bez toleranční doby.

Příklady: 50 km navíc za 5.25 = 262.50; zpoždění 1 hodina a 1 sekunda za 200/h = 400. Přesné vrácení v termínu je bez časového příplatku. Základní `totalPrice` zůstává stejná, celkový účet tvoří základní cena a aktivní příplatky. Příplatky se zobrazují stávajícími endpointy pro charges a platební výpis.

Příplatek obsahuje `source: RETURN_MILEAGE` nebo `RETURN_LATE`; ruční příplatky mají `source: null`. Souběžné vrácení nevytvoří duplicity. Platí stávající možnost administrátorského storna příplatku. Překročení maximálního účtu 99 999 999.99 skončí validační chybou a vrátí zpět celou transakci včetně stavu a tachometru auta. Nevytvářejte ručně stejné příplatky za nájezd či zpoždění, pokud jsou pro rezervaci zapnuté automatické sazby.

## Historické ověření řidiče

`GET /api/reservations/admin/:id/driver-verification` vrací `{ snapshot }`. Při předání se uloží ID zákazníka, číslo řidičského průkazu, jeho platnost a kategorie, čas a administrátor původního ověření a čas zachycení při předání. Změna profilu ani další vrácení auta tento záznam nepřepíše. Záznam se neposílá v běžných odpovědích rezervací ani MCP; číst ho může jen administrátor.

Před předáním a u starých pronájmů, které už byly předané před migrací, je `snapshot: null`. Historie se nedoplňuje z aktuálních údajů, které nemusejí odpovídat tehdejšímu stavu.

## Migrace

Přibyly tři migrace: `AddAgreedTermsAndDriverHistory`, `AddAutomaticReturnCharges`, `AddVehicleImages`. Stávajícím rezervacím ponechávají neomezené kilometry a nulové automatické sazby. Z kořene projektu se aplikují příkazem `pnpm db:migrate`.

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

Cenová nabídka a vytvoření rezervace kontrolují plánované vyzvednutí i vrácení na příslušných pobočkách. Databázový trigger chrání také přímé zápisy plánovaných termínů. Při skutečném vyzvednutí se navíc kontroluje aktuální otevírací doba. Skutečné vrácení lze zaevidovat i mimo ni, aby bylo možné uzavřít opožděný pronájem. Změna rozvrhu nezruší existující rezervace; aktualizovaný rozvrh se použije pro další nabídky a skutečné vyzvednutí.

## Kontrola shody entit a databáze

Nové migrace jsou `AddBirthDateReservationNumbersAndOpeningHours` a `StabilizeReservationNumberDefault`. Aplikujte je pomocí `pnpm db:migrate`. Automatickou synchronizaci schématu ponechte vypnutou; databázové funkce, sekvence a triggery vznikají přes migrace.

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
denní nájemné, kauce, zahrnuté kilometry, sazby za překročení kilometrů
a pozdní vrácení. Nově vytvořená auta mají událost `VEHICLE_CREATED`.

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
