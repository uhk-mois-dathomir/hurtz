# Hurtz

## První spuštění

### Požadavky

- Node.js 24.14+ (řada 24 LTS), Corepack; Docker používá `node:24-alpine`
- pnpm 11.25.0 (verze je připnutá v `package.json`)
- Docker Desktop s Docker Compose, spuštěný před inicializací databáze

### 1. Nainstalujte závislosti

Přejděte do adresáře, kam jste projekt naklonovali. Všechny příkazy níže spouštějte z kořene projektu `hurtz`.

```bash
cd hurtz
corepack enable
corepack prepare pnpm@11.25.0 --activate
pnpm install
```

### 2. Vytvořte lokální konfiguraci

```bash
cp .env.example .env
```

Soubor `.env` se vytváří v kořeni repozitáře; backend i migrační příkazy jej načítají odtud. Pokud už `.env` máte, nepřepisujte jej. Výchozí heslo slouží pouze pro lokální vývoj.

V PowerShellu lze použít také `Copy-Item .env.example .env`. Výchozí DB údaje odpovídají `docker-compose.yml`.

### 3. Inicializujte strukturu PostgreSQL – bez demo dat

```bash
pnpm db:init
```

To spustí PostgreSQL, počká na dokončení jeho healthchecku a aplikuje pouze TypeORM migrace. **Nevloží žádné demo vozidlo, pobočku ani uživatelský účet.**

Samostatné příkazy pro další práci:

```bash
pnpm db:up
pnpm db:migrate
```

Výchozí schéma je v jediné migraci `apps/backend/src/database/migrations/1791676800000-InitialSchema.ts`. Obsahuje tabulky, cizí klíče, indexy, sekvence, funkce a triggery. Budoucí změny schématu přidávejte jako nové migrace; `synchronize` zůstává vypnuté.

Tato výchozí migrace nahrazuje původní migrační historii a vyžaduje prázdnou databázi. Pro úplný reset lokálního PostgreSQL v Dockeru (smaže všechna data projektu):

```bash
docker compose down --volumes
pnpm db:init
```

Migrace nevytváří účty ani demo data. Backend v režimu `development` po dokončení migrací automaticky vloží dvě demo pobočky a 34 vozidel. Dokončení zaznamená v databázi a při dalších startech seed přeskočí, i když některé demo auto smažete. Ruční `pnpm db:seed` má stejné jednorázové chování. V režimech `test` a `production` se demo data automaticky nevkládají.

### 4. Spusťte aplikaci

```bash
pnpm dev
```

Pro práci pouze na backendu spusťte z kořene repozitáře:

```bash
pnpm dev:backend
```

Pro celou aplikaci můžete místo `pnpm dev` otevřít dva terminály a v jednom spustit `pnpm dev:backend`, ve druhém `pnpm dev:frontend`. Backend se při úpravách automaticky restartuje.

- Frontend: http://localhost:5173
- Backend: http://localhost:3000
- Swagger: http://localhost:3000/api/docs
- Health check: http://localhost:3000/api/health
- MCP endpoint: http://localhost:3000/mcp

### Ověření spuštění a další starty

Po startu backendu ověřte spojení s PostgreSQL:

```bash
curl --fail http://localhost:3000/api/health
```

Očekávaná odpověď obsahuje `"status":"ok"` a stav databáze `"up"`. REST API lze vyzkoušet ve Swaggeru na http://localhost:3000/api/docs. Databáze po prvním vývojovém startu obsahuje demo pobočky a auta. Pro zákaznický účet použijte registraci v aplikaci nebo `POST /api/auth/register`. Administrátorský účet bude možné založit novým seedem, až bude připraven.

Při dalším spuštění už nekopírujte konfiguraci ani nezakládejte účty znovu:

```bash
pnpm db:init
pnpm dev:backend
# V druhém terminálu pro celou aplikaci:
pnpm dev:frontend
```

`pnpm db:init` aplikuje jen dosud neprovedené migrace a zachová existující data. Servery zastavíte pomocí Ctrl+C, PostgreSQL pomocí `pnpm db:down`. Data zůstanou v Docker volume.

### Časté problémy při spuštění

- **Commit ve WebStormu hlásí `pnpm: command not found`:** hook používá `corepack pnpm`, takže stačí dostupný Node.js a Corepack v prostředí IDE. Pro přímé používání `pnpm` lze na macOS bez administrátorských práv spustit `mkdir -p "$HOME/.local/bin"` a `corepack enable --install-directory "$HOME/.local/bin" pnpm`; tento adresář musí být v `PATH`.
- **Cannot connect to the Docker daemon:** spusťte Docker Desktop a počkejte, až je připravený, potom zopakujte `pnpm db:init`.
- **Port 5432 je obsazený:** nastavte v kořenovém `.env` například `DB_PORT=5433` a spusťte znovu `pnpm db:init`. Compose i backend použijí tento port.
- **Port 3000 je obsazený:** ukončete druhou instanci backendu. Při změně `PORT` se musí upravit také cílová adresa frontendové proxy.
- **Chybí tabulka nebo relace:** backend při startu aplikuje zbývající migrace před seedem. Zkontrolujte chybu migrace a připojení k PostgreSQL; samostatně lze spustit `pnpm db:migrate`.
- **Přihlášení k PostgreSQL selže po změně hesla:** existující volume si ponechává původní heslo. Vraťte konfiguraci k původním údajům nebo změňte heslo přímo v databázi. Samotné přepsání `.env` heslo v databázi nezmění.
- **Chyba Corepacku nebo jiná verze pnpm:** ověřte `pnpm --version` (11.25.0) a znovu aktivujte verzi uvedenou výše.

### MCP pro externí ChatGPT klienty

Hurtz poskytuje samostatné MCP rozhraní na `/mcp`. Integrovaný chat a přímé
volání OpenAI API nejsou součástí backendu a není potřeba `OPENAI_API_KEY`.

Nástroje MCP (všechny přes `src/modules/mcp/`):

- `list_branches`: aktivní pobočky a veřejné adresy
- `get_vehicle_details`: veřejné parametry auta bez GPS, VIN a kilometrů
- `list_my_reservations`: stránkovaný přehled rezervací autentizovaného zákazníka
- `get_reservation_details`: detail vlastní rezervace; cizí je nedostupná
- `search_vehicles`: dostupnost a filtrování vozidel
- `quote_reservation`: aktuální cenová nabídka se serverovým otiskem
- `create_reservation`: vytvoření rezervace s potvrzenými podmínkami nabídky
- `cancel_reservation`: storno vlastní rezervace
- `get_my_profile`: vlastní kontaktní údaje, řidičský průkaz a stav jeho ověření
- `update_my_profile`: změna telefonu, data narození a údajů řidičského průkazu; změna průkazu ruší ověření
- `get_reservation_statement`: vlastní vyúčtování, doplatky, zaplacené nájemné a zbývající doplatek
- `list_reservation_payments`: vlastní platby a refundace včetně stavu
- `get_rental_instructions`: termíny, adresy, otevírací doba a podmínky vlastní výpůjčky
- `quote_reservation_change`: nabídka změny termínu nebo prodloužení s novou celkovou cenou
- `change_reservation`: potvrzená změna termínu vlastní rezervace

Administrátorský účet dostane na stejném `/mcp` místo zákaznických nástrojů tyto:

- `admin_get_dashboard`: statistiky flotily a rezervací
- `admin_list_fleet`, `admin_get_fleet_vehicle`: interní data vozidel (stav, pobočka, GPS, kilometry, VIN)
- `admin_update_fleet_vehicle`: změna údajů vozidla se stejnými pravidly jako REST (nikdy `RENTED`)
- `admin_list_vehicle_images`: galerie fotek vozidla v pořadí zobrazení
- `admin_set_vehicle_images`: nahrazení celé galerie (max. 20 http(s) URL s popisem, první je titulní)
- `admin_list_reservations`, `admin_get_reservation`, `admin_list_overdue_rentals`: přehled a detail rezervací

Zápisové nástroje musí externí MCP klient vyžadující souhlas uživatele
prezentovat k potvrzení před voláním. MCP nyní vyžaduje přihlašovací
cookie Hurtzu v lokálním režimu. Pro externí přístup se používá OAuth
propojení účtu, vyžadující skutečně dostupné HTTPS nasazení.

### Připojení externího ChatGPT / MCP klienta přes OAuth

Backend neposílá žádné požadavky na OpenAI API. Klient používá vzdálený MCP
endpoint a propojí účet zákazníka Hurtzu prostřednictvím OAuth 2.1 + PKCE.

V konfiguračním souboru `.env` pro veřejné nasazení nastavte:

```dotenv
NODE_ENV=production
AUTH_COOKIE_SECURE=true
MCP_PUBLIC_URL=https://hurtz.example.com/mcp
MCP_OAUTH_ISSUER=https://hurtz.example.com
```

Příklad adres nahraďte skutečnou HTTPS doménou. OAuth issuer musí být přesně
stejný origin jako veřejné MCP URL. Veřejné HTTPS musí zajistit hosting. Backend sám nevytváří certifikáty;
pro školní projekt není potřeba přidávat vlastní síťovou infrastrukturu. Spusťte `pnpm db:migrate`
pro tabulky OAuth klientů a tokenů.

Externímu MCP klientovi nastavte URL **`https://hurtz.example.com/mcp`**.
Server vrátí výzvu `401` s odkazem na protected-resource metadata
`/.well-known/oauth-protected-resource/mcp`. Na
`/.well-known/oauth-authorization-server` jsou OAuth metadata včetně
autorizačního endpointu, token endpointu a dynamické registrace klientů.

OAuth používá Authorization Code s `S256` PKCE a povinným `resource`
parametrem při autorizaci i výměně tokenů. Uživatel se přihlásí vlastními
údaji Hurtzu a výslovně povolí propojení. Pokud účet zatím nemá, může
z OAuth obrazovky založit standardní zákaznický účet a následně zvlášť
potvrdit propojení. Samotná registrace přístup externímu klientovi neuděluje. Přístupový token je vázán na účet,
klienta, zdroj a rozsah oprávnění. Přístupové tokeny platí jednu hodinu.
Volitelný `offline_access` poskytne obnovovací token s rotací a platností
30 dní; tokeny jsou v databázi uloženy pouze jako SHA-256 otisky. Po změně
hesla či odhlášení ze všech zařízení se starší OAuth tokeny zneplatní.
Opakované použití otočeného refresh tokenu odvolá celou rodinu tokenů.
Odvolání OAuth tokenu přes `/oauth/revoke` také zneplatní všechny
access/refresh tokeny stejné rodiny, včetně už otočených refresh tokenů.
Zákazník může zobrazit propojené klienty na `GET /api/auth/connected-apps`
a odpojit je na `DELETE /api/auth/connected-apps/:clientId`.

Oprávnění `mcp:read` umožňuje vyhledávání, nabídky a čtení vlastního profilu, rezervací a vyúčtování.
Oprávnění `mcp:write` umožňuje vytváření, rušení a změny rezervací a úpravu vlastního profilu. Externí
klient musí před zápisovým nástrojem získat souhlas uživatele; samotná
anotace nástroje neslouží jako serverová kontrola tohoto souhlasu.
Při zápisu se znovu kontroluje cena, termín i vlastnictví rezervace.

**Poznámka:** Reálné připojení přes konkrétní verzi ChatGPT a celý
prohlížečový OAuth tok je nutné vyzkoušet až na nasazeném HTTPS serveru.
Bez veřejné URL běží lokální MCP dál se stávajícím cookie přihlášením,
ale pouze v režimu `development` nebo `test`. V produkci `/mcp`
vyžaduje OAuth bearer token; samotná webová session cookie nestačí.

### Kontroly projektu

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

### Kontroly pouze backendu

```bash
pnpm --filter @hurtz/backend lint
pnpm --filter @hurtz/backend typecheck
pnpm --filter @hurtz/backend test
pnpm --filter @hurtz/backend build
```

Produkční sestavení backendu lze lokálně spustit příkazem `pnpm --filter @hurtz/backend start` po úspěšném buildu; databáze a migrace musí být připravené stejně jako ve vývoji.

### E2E testy (destruktivní)

Spouštějte pouze nad **samostatně vytvořenou** databází `hurtz_test`:

```bash
# Jednorázově vytvořte samostatnou testovací DB (pro výchozí DB_USERNAME=hurtz):
docker compose exec -T postgres createdb -U hurtz hurtz_test
# Tento příkaz smaže testovací data pouze v hurtz_test:
DB_NAME=hurtz_test HURTZ_E2E_ALLOW_DESTRUCTIVE_TESTS=true pnpm test:e2e
```

V PowerShellu nejdřív nastavte `$env:DB_NAME='hurtz_test'` a `$env:HURTZ_E2E_ALLOW_DESTRUCTIVE_TESTS='true'`, potom spusťte `pnpm test:e2e`.

### Retence idempotentních rezervací

Hlavičku `Idempotency-Key` lze poslat při `POST /api/reservations`. Stejný zákazník
se stejným klíčem a totožnými podmínkami dostane původní rezervaci, nikoliv druhou.
Při použití klíče s jinými podmínkami dostane `409 Conflict`.

Klíče dokončených rezervací se uchovávají po dobu `DATA_RETENTION_DAYS` (výchozí
hodnota 30 dní), stejně jako další retenční data aplikace. Údržba běží při startu
backendu a poté každou hodinu. Staré klíče se mažou dávkově (max. 500 na běh)
a samotné rezervace se **nikdy** nemažou. Nedokončené klíče se neodstraňují;
jejich transakce se musí nejprve dokončit nebo vrátit zpět.

Po vypršení retenční doby může být stejný klíč znovu použit, proto klienti
nemají opakovat staré požadavky po této době.

### Zákaznické profily, platby a předání auta

Nové tabulky a kontroly se vytvoří standardním `pnpm db:migrate`. Stávající data
se doplní při migraci; není potřeba databázi mazat. Pobočky mají stabilní UUID `id`,
jejich názvy lze změnit přes `PATCH /api/branches/:name` s tělem `{ "name": "Nový název" }`.
Názvy poboček uložené u rezervace zůstávají historickým snímkem.

Nové funkce jsou dostupné přes backend API a Swagger na `http://localhost:3000/api/docs`.
Po přihlášení Swagger používá session cookie pro aktuální účet.

| Funkce                                              | Endpoint                                        | Přístup                               |
| --------------------------------------------------- | ----------------------------------------------- | ------------------------------------- |
| Zobrazit/upravit telefon a číslo řidičského průkazu | `GET/PATCH /api/customers/me`                   | Zákazník                              |
| Zobrazit zákaznický profil                          | `GET /api/customers/:userId`                    | Administrátor                         |
| Zobrazit platby rezervace                           | `GET /api/payments/reservations/:reservationId` | Vlastník rezervace nebo administrátor |
| Založit platbu za pronájem                          | `POST /api/payments`                            | Administrátor                         |
| Potvrdit/neúspěšně uzavřít platbu                   | `PATCH /api/payments/:id/status`                | Administrátor                         |
| Zaznamenat částečné nebo úplné vrácení peněz        | `POST /api/payments/:id/refunds`                | Administrátor                         |

Profil přijímá telefon, číslo průkazu, datum platnosti a skupiny oprávnění; úplný příklad je v části „Platnost a skupiny řidičského průkazu“ níže.
Ověření přijímá `{ "verified": true }` a vyžaduje kompletní, platné údaje průkazu. Změna těchto údajů automaticky zruší předchozí
ověření; samotná změna telefonu ho zachová. Telefon a průkaz jsou volitelné,
aby zůstal funkční stávající registrační a rezervační formulář.

Platbu založte například s tělem
`{ "reservationId": "UUID rezervace", "kind": "RENTAL", "method": "SIMULATED", "amount": 1000 }`.
Metody jsou `SIMULATED`, `CASH` a `BANK_TRANSFER`; evidují se jen platby nájemného a jejich vratky.
Nová platba má stav `PENDING`; přes endpoint pro stav ji označte `{ "status": "PAID" }`
nebo `{ "status": "FAILED" }`. Vrácení peněz přijímá `{ "amount": 200 }` a vytvoří
samostatný záznam navázaný na původní platbu. Měna se přebírá z rezervace.
Backend hlídá cenu nájmu, součet refundací a souběžné požadavky. Zpracované platby
nelze přepisovat. Jde o evidenci a školní simulaci plateb; skutečná platební brána není připojena.

Do nabídky `POST /api/reservations/quote` i následné rezervace lze přidat
`pickupBranchId` a `returnBranchId` z `GET /api/branches`. Bez nich se použije
aktuální pobočka auta. Vyzvednutí musí odpovídat aktuální poloze auta; jiné místo
vrácení je povolené, pokud nenaruší návaznost již potvrzených rezervací.
Oba požadavky musí obsahovat stejné pobočky, protože jsou součástí potvrzovaného fingerprintu.
Při vrácení se auto přesune na cílovou pobočku a staré GPS souřadnice se odstraní.

Administrátorské endpointy pro vyzvednutí a vrácení auta navíc přijímají
`fuelPercent` (celé číslo 0–100, u elektromobilu stav baterie) a `conditionNotes`
(maximálně 2000 znaků). Například
`{ "odometerKm": 12500, "fuelPercent": 80, "conditionNotes": "Oděrka na zadním nárazníku" }`.
Databáze kontroluje vazbu předání na stav rezervace, dvojici GPS souřadnic
a kolize rezervací se servisními blokacemi i při přímém SQL zápisu.

### Jednoduché vyúčtování

Cena rezervace je součinem sjednané denní sazby a počtu účtovaných dnů.
Dodatečné platební položky a sazby za kilometry a pozdní vrácení byly
odstraněny. `GET /api/payments/reservations/:id/statement` vrací cenu
pronájmu, uhrazené nájemné a zbývající částku. Nadále je možné evidovat
platbu za pronájem (`kind: "RENTAL"`) a provést refundaci.

Platby obsahují pouze nájemné (`RENTAL`) a vratky (`REFUND`). Historické platby předchozího typu jsou odstraněny datovou migrací.

### Platnost a skupiny řidičského průkazu

Profil přes `PATCH /api/customers/me` přijímá také `driverLicenseValidUntil`
ve formátu `YYYY-MM-DD` a `driverLicenseCategories`, například:

```json
{
  "driverLicenseNumber": "AB123456",
  "driverLicenseValidUntil": "2030-12-31",
  "driverLicenseCategories": ["B", "BE"]
}
```

Podporované skupiny jsou `AM`, `A1`, `A2`, `A`, `B1`, `B`,
`BE`, `C1`, `C1E`, `C`, `CE`, `D1`, `D1E`, `D`, `DE` a `T`.
Předání auta vyžaduje zákaznický účet, číslo průkazu, platnost v den
předání a skupinu B. Samostatné administrátorské ověření průkazu bylo
odstraněno. Neúspěšná kontrola vrátí HTTP 409 a nezmění stav auta ani
rezervace.

### Historie dokončeného servisu

Administrátor zapisuje dokončený servis přes
`POST /api/fleet/:vehicleId/service-records`, například:

```json
{
  "completedAt": "2026-10-09T14:00:00Z",
  "result": "Výměna oleje a filtru, kontrola brzd",
  "provider": "Školní dílna",
  "cost": 1500,
  "odometerKm": 25000
}
```

Měna se přebírá z auta. Volitelný `vehicleBlockId` propojí záznam s plánovanou
servisní blokací stejného auta; jednu blokaci lze propojit s jedním dokončením.
Dokončení musí být v minulosti a po začátku navázané blokace. Backend kontroluje
návaznost kilometrů, nikdy nesníží aktuální tachometr a vyšší stav zapíše do auta
ve stejné transakci. Servis nelze zapsat u aktuálně půjčeného auta.

`GET /api/fleet/:vehicleId/service-records?page=1&limit=50` vrátí stránkovanou
historii. Záznamy se nepřepisují ani nemažou. Odstranění plánované blokace zachová
servisní záznam a vyprázdní pouze jeho vazbu na blokaci. Zápis historie sám nemění
termín blokace ani provozní stav auta; ty se spravují stávajícími endpointy pro
servisní blokace a flotilu.

### Zastavení databáze

```bash
pnpm db:down
```

**Pozor:** `docker compose down -v` navíc nevratně odstraní celý lokální databázový volume.

## Návaznost poboček a storno rezervace

Pobočka vyzvednutí budoucí rezervace se odvozuje od vrácení předchozí potvrzené
rezervace stejného auta; bez předchozí rezervace se použije aktuální pobočka auta.
Výchozí pobočka vrácení odpovídá plánovanému vyzvednutí. Stejnou polohu používá
vyhledávání dostupnosti s filtrem pobočky i nabídka rezervace. Při skutečném předání
musí být auto fyzicky na sjednané pobočce.

`PATCH /api/reservations/:id/cancel` přijímá volitelné tělo
`{ "reason": "Změna plánů" }`. Rezervace vrací `cancelledAt` a `cancellationReason`.
Opakované storno zachová původní údaje. U historických storen migrace převezme čas
z auditu, pokud existuje; jinak použije čas vytvoření jako přibližnou hodnotu.

Storno i označení `NO_SHOW` vrátí HTTP 409, pokud by další rezervace očekávala auto
na pobočce, kam se po odstranění jízdy nedostane. Nejdříve je nutné vyřešit
navazující rezervaci. Tento postup chrání i databázový trigger.
Storno nevrací platby automaticky; administrátor vypořádá zaplacené nájemné
přes stávající refundace. Platby i historie storen zůstávají dohledatelné.

Entity obsahují názvy databázových cizích klíčů, kontrol a výjimek proti překryvu.
Ručně spravované indexy jsou označené `synchronize: false`, aby generátor zachoval
jejich původní definici. Databázový regresní test kontroluje, že generátor po
aplikaci migrací nenavrhuje žádnou změnu schématu.

### Zákaznické MCP a změny rezervací

Všech 15 zákaznických nástrojů je určeno výhradně přihlášenému zákazníkovi. Identita pochází z autentizace, nikoli ze vstupu asistenta. Administrátorské nástroje (`admin_*`) se zobrazují a provádějí jen pro roli `ADMIN`, čtení vyžaduje `mcp:read`, zápis `mcp:write` a zápisy se auditují se zdrojem `MCP`. MCP nemůže předávat/vracet auta, ověřovat průkazy, měnit role, inkasovat platby nebo provádět refundace. Backend zatím nemá poskytovatele online platebních odkazů; platební nástroje čtou skutečné záznamy.

Před převzetím lze změnit termín budoucí rezervace se stejným autem a pobočkami. Převzatou výpůjčku lze pouze prodloužit, dokud její původní konec neuplynul. Nejprve se volá `quote_reservation_change`; klient ukáže původní i nové termíny, novou celkovou cenu, rozdíl ceny a zachované podmínky. Po výslovném souhlasu zákazníka volá `change_reservation` s přesným otiskem a cenou. Backend pod zámky znovu kontroluje stav, dostupnost, servis, návaznost poboček a otevírací dobu. Nabídka auto neblokuje.

Zůstává sjednaná denní sazba a měna. Změna ceny neinkasuje platbu ani automaticky nevrací přeplatek. Po ztracené odpovědi klient nejprve načte detail rezervace; opakované použití staré nabídky se odmítá.

Migrace `1791680401000-RemoveLegacyRentalFees` odstraní tabulku
`reservation_amendments`; změny termínů se dál zaznamenávají v auditu.
Zároveň ruší tabulky `reservation_charges` a `deposit_applications` a
související sloupce vozidel, rezervací a zákaznických profilů.
Jde o nevratnou ztrátu části historických dat; před použitím na
existující databázi je nutná záloha. Migraci aplikujte pomocí
`pnpm db:migrate` (vývojový start ji také spouští).

## Omezení požadavků a bezpečnost relací

Rate limiting vybraných REST endpointů, přihlašování, OAuth, MCP a rezervačních
zápisů používá společné paměťové úložiště `@nestjs/throttler` v rámci jedné
instance backendu. Nevytváří databázové tabulky ani vlastní PostgreSQL spojení.
Limity se po restartu resetují a mezi více instancemi nejsou sdíleny; nasazení
s jednou instancí proto nepotřebuje Redis. Klíče jsou SHA-256 otisky.
Standardní úložiště NestJS nemá vlastní hranici 20000 klíčů (tu používá jen
testovací `FixedWindowRateLimiter`). Po překročení limitu se požadavky blokují
po dobu příslušného okna; odmítnutí blokaci neprodlužují. Při selhání úložiště
se požadavek zamítne, REST vrací HTTP 503. Globální guard uplatňuje jen pravidla
výslovně vyjmenovaná v `PUBLIC_RATE_LIMIT_RULES`, nikoli plošný limit na každou
REST cestu.

Veřejné REST endpointy mají samostatné limity na IP:

| Endpoint                             | Požadavky za minutu |
| ------------------------------------ | ------------------: |
| `/api/weather/*`                     |                  30 |
| `POST /api/reservations/quote`       |                  30 |
| `GET /api/reservations/availability` |                  60 |
| `GET /api/vehicles` a jeho podcesty  |       120 dohromady |
| `GET /api/branches` a jeho podcesty  |       120 dohromady |

GET a odpovídající HEAD čerpají stejný rozpočet. Velikost písmen, koncové lomítko
ani změny query parametrů nevytvářejí nový rozpočet. HTTP omezení vrací 429 a
`Retry-After`.

Přihlášení a OAuth consent zachovávají limit 20 požadavků za 5 minut na IP pro
každý endpoint. Navíc sdílejí rozpočet 40 pokusů za 5 minut na normalizovaný e-mail
napříč IP adresami i oběma endpointy. Do paměti se ukládá SHA-256 otisk e-mailu.
Odmítnuté pokusy neprodlužují konec okna; nevzniká trvalé uzamčení účtu.

MCP volá doménové služby přímo, takže nečerpá limity veřejného REST API.
Každý zákaznický účet má společný limit 240 spuštění nástrojů za minutu napříč
AI klienty a OAuth tokeny. Z toho nejvýše 30 může být zápisových; zápisy sdílejí
jeden rozpočet napříč nástroji. Běžné paralelní dávky jsou povolené. Handshake a
výpis nástrojů tento rozpočet nečerpají. Chybový výsledek nástroje obsahuje
`isError: true`, `code: RATE_LIMITED` a `retryAfterSeconds`, který má AI respektovat.
Transport `/mcp` má navíc vysoký limit 1200 HTTP požadavků za minutu na IP a metodu
POST/GET/DELETE; HEAD sdílí limit s GET. Zohledňuje sdílené výstupní IP AI hostů.

API, OAuth a MCP odpovědi včetně chyb dostávají `Cache-Control: no-store`.
Frontend po přihlášení nebo odhlášení synchronizuje karty přes `BroadcastChannel`
(s náhradou přes událost `storage`), zruší staré dotazy a vymaže uživatelská data
z cache. Při návratu do okna ověří identitu znovu na serveru. Mezi kartami se
neposílají přihlašovací údaje. Tooltip mapy vkládá hodnoty vozidla přes `textContent`.

Pro produkční proxy nastavte `TRUST_PROXY_ADDRESSES` na skutečné IP/CIDR důvěryhodných
proxy (seznam oddělený čárkami). Má přednost před starším `TRUST_PROXY=true`, které
důvěřuje jednomu hopu. Výchozí `false` je vhodné pro přímé spojení. Při nasazení
ověřte, že dva klienti za proxy mají odlišné `request.ip` a že přímý klient nemůže
podvrhnout adresu hlavičkou `X-Forwarded-For`. Konkrétní adresy určuje síť nasazení.

## Transakce v aplikačním kódu

Transakce spravuje `@nestjs-cls/transactional` s TypeORM adaptérem. `@Transactional()`
vyznačuje atomickou servisní operaci; vnořená volání standardně sdílejí jednu transakci
(`REQUIRED`). Repozitáře získávají aktuální repozitář přes injektovaný
`TransactionHost<TransactionalAdapterTypeOrm>` a jeho `tx.getRepository(Entity)`.
`EntityManager` se neposílá v parametrech mezi službami ani repozitáři. Repozitář
se vyhodnocuje při přístupu, nikoli jednou v konstruktoru, aby respektoval aktuální kontext.

Běžná čtení (vyhledávání, seznamy, detaily) žádnou explicitní transakci neotevírají:
`TransactionHost.tx` mimo transakci vrací standardní manager hlavního `DataSource`.
Operace vyžadující konzistentní snapshot nebo zámky mají vlastní hranici; patří sem
cenová nabídka a platební souhrn stejně jako před tímto refaktorem. Pro část metody,
kde je potřeba zachovat přesný okamžik commitu nebo následného zpracování chyby,
se používá `TransactionHost.withTransaction(() => ...)` bez manageru v callbacku.

REST i MCP volají stejnou doménovou operaci. Ta uloží změnu i audit ve společné
transakci a dostane pouze zdroj auditu (`REST` / `MCP`). Ověření hesla při přihlášení
zůstává před transakcí. Rate limiting používá paměťové úložiště NestJS mimo
transakční kontext; pokusy se proto započítávají i při neúspěšné operaci.

## Databázové limity a odolnost

Přihlášení ověřuje heslo před otevřením transakce. Pod zámkem uživatele následně
porovná hash i `authVersion`, aby souběžná změna hesla nebo odhlášení všech sessions
zabránily vydání session ze starých údajů. Úklid expirovaných sessions běží pouze
v plánované údržbě, nikoli během registrace či přihlášení.

Cenová nabídka čte konzistentní snapshot (`REPEATABLE READ`) bez zámku vozidla.
Závazná rezervace nadále zamyká vozidlo a znovu kontroluje cenu i dostupnost.
Vytvoření, změna a zrušení rezervace sdílejí limit 30 pokusů za minutu na účet
napříč REST a MCP. Započítávají se i neúspěšné pokusy; REST vrací 429 a `Retry-After`,
MCP vrací `RATE_LIMITED` a prodlevu. Počítadla se sdílejí pouze uvnitř jedné instance backendu.

`DB_LOCK_TIMEOUT_MS` (3000 ms) omezuje čekání na SQL zámky a musí být kratší než
`DB_STATEMENT_TIMEOUT_MS` (15000 ms). Platí pro všechna aplikační pool spojení,
včetně údržby. Dotazy přes `DB_SLOW_QUERY_MS` (1000 ms) zapisují událost `slow_query`
s délkou běhu; SQL ani parametry se nelogují kvůli přihlašovacím a osobním údajům.
Pomalé administrativní operace podléhají stejnému limitu; hodnoty upravte podle
měření. Startup i CLI migrace mají request timeouty vypnuté. Startup používá
jediné spojení pro advisory lock i migrace a poté obnoví aplikační timeouty.

Trigger kontroly průkazu čte `hurtz.business_time_zone`, které aplikační i CLI
spojení nastavují z `BUSINESS_TIME_ZONE`. Pro ruční SQL spojení bez tohoto nastavení
zůstává výchozí `Europe/Prague`. Nová migrace nemění historické snapshoty.

Stránkované vstupy REST i MCP přijímají nejvýše stránku 10000. Historie plateb
`GET /api/payments/reservations/:reservationId` nyní vrací obálku
`{ items, page, limit, total, hasMore }`, výchozí velikost 50, maximum 100. Totéž stránkování
podporuje MCP nástroj `list_reservation_payments`. Administrace obsahuje navigaci
stránkami; finanční souhrn počítá databáze nad celou historií včetně vratek nájemného.
OAuth bez explicitního scope žádá pouze `mcp:read`; zápis musí klient vyžádat.
Hodinová údržba zpracuje nejvýše 20 dávek po 500 expirovaných idempotency klíčích.

Vyhledávání vozidel a rezervací má GIN trigramové indexy (`pg_trgm`) přidané novou
migrací. Výrazy indexů odpovídají dotazům. Administrativní vyhledávání rezervací
nejprve zúží kandidáty přes index zákaznických údajů a index vozidel, potom uplatní
původní úplnou podmínku. Zachovává tak i fráze přes hranici zákazníka a auta,
živé názvy vozidel a původní význam ILIKE wildcardů. Krátké vzory bez tří doslovných
znaků používají původní filtr; zrychlení všech možných vzorů není zaručeno.

U stránkovaného hledání, rezervací, flotily, auditu, plateb a servisních záznamů lze
poslat `includeTotal=false`. Odpověď má `total: null` a přesné `hasMore` z jednoho
řádku navíc; `items` stále obsahuje nejvýše `limit` záznamů. Výchozí `true` zachovává
přesný počet, ale neúplná ne-prázdná stránka a první prázdná stránka jej odvodí bez
COUNT. Prázdná stránka za koncem seznamu se nepovažuje za důkaz celkového počtu.
Administrativní seznam rezervací, audit a historie plateb počty nevyžadují.
MCP tuto volbu podporuje pro seznam vlastních rezervací a historii plateb.
Historie událostí flotily a přehled opožděných vratek také vynechají COUNT,
když lze počet odvodit z načtené stránky. OFFSET zůstává omezen stránkou 10000;
kurzory nejsou potřebné pro splnění původního požadavku na horní hranici stránky.

Opakovatelné měření na dočasných syntetických tabulkách (50000 vozidel a 200000
rezervací; nejde o produkční zátěžový test) spustíte z kořene:

```sh
DB_NAME=hurtz_test HURTZ_E2E_ALLOW_DESTRUCTIVE_TESTS=true pnpm db:benchmark:search
```

Skript porovnává `EXPLAIN (ANALYZE, BUFFERS)` před indexací a po ní a ověřuje
shodu výsledků. Volitelný argument je cesta k JSON souboru s úplnými plány.
V lokálním měření selektivních vzorů vyšly časy: vozidla 12,213 → 0,391 ms,
rezervace podle auta 117,480 → 0,827 ms a podle zákazníka 116,359 → 2,000 ms.
Tyto výsledky dokládají přínos na uvedeném datasetu, nikoli garantovanou latenci
produkce. Integrační testy ověřují také hledání přes hranice polí, změnu názvu
vozidla, stránkování bez počtů a atomický limit přes dvě nezávislá připojení.

### Frontend a prohlížečové testy

Úvodní stránka je na `/about`, katalog na `/` a týdenní přehled obsazenosti pro
administrátory na `/admin/calendar`. Filtry katalogu, stránkování i termín pronájmu
se přenášejí v URL. Mapa vozového parku zobrazuje celý výběr nezávisle na tabulce.

`pnpm test:ui` spouští Playwright proti skutečnému API a PostgreSQL v oddělené databázi
`hurtz_test`. Před prvním spuštěním nainstalujte Chromium příkazem
`pnpm --filter @hurtz/frontend test:ui:install` a spusťte PostgreSQL přes `pnpm db:up`.
Testy používají porty 3001 a 5174, připraví své účty a data a nepoužívají vývojovou
databázi. Nespouštějte je současně s backendovými databázovými testy, které používají
stejnou izolovanou databázi. Desktopové a mobilní scénáře kontrolují rezervaci,
změnu termínu, storno, předání a vrácení, simulovanou platbu, refundaci, fotografie,
servis, oprávnění a OAuth. Samostatná kontrola ověřuje šířky 320, 768 a 1024 bodů.

Fotografie a fonty jsou lokálně v `apps/frontend/public`. Zdroje fotografií jsou
v `images/CREDITS.md`, licence fontů v `fonts/`. Stejné soubory používají OAuth stránky
přes přesně vyjmenované cesty `/oauth/assets/`. Telefon `+420 000 000 000` je výslovně
ukázkový a není aktivní; před produkčním použitím doplňte skutečný kontakt.
