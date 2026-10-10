# Hurtz

## První spuštění

### Požadavky

- Node.js 22.14+ (řada 22 LTS), Corepack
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
- `get_reservation_statement`: vlastní vyúčtování, doplatky, držená/použitá kauce a její použití
- `list_reservation_payments`: vlastní platby a refundace včetně stavu
- `get_rental_instructions`: termíny, adresy, otevírací doba a podmínky vlastní výpůjčky
- `quote_reservation_change`: nabídka změny termínu nebo prodloužení s novou celkovou cenou
- `change_reservation`: potvrzená změna termínu vlastní rezervace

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

| Funkce                                              | Endpoint                                                   | Přístup                               |
| --------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------- |
| Zobrazit/upravit telefon a číslo řidičského průkazu | `GET/PATCH /api/customers/me`                              | Zákazník                              |
| Zobrazit zákaznický profil                          | `GET /api/customers/:userId`                               | Administrátor                         |
| Potvrdit/zrušit ověření průkazu                     | `PATCH /api/customers/:userId/driver-license-verification` | Administrátor                         |
| Zobrazit platby rezervace                           | `GET /api/payments/reservations/:reservationId`            | Vlastník rezervace nebo administrátor |
| Založit platbu nebo kauci                           | `POST /api/payments`                                       | Administrátor                         |
| Potvrdit/neúspěšně uzavřít platbu                   | `PATCH /api/payments/:id/status`                           | Administrátor                         |
| Zaznamenat částečné nebo úplné vrácení peněz        | `POST /api/payments/:id/refunds`                           | Administrátor                         |

Profil přijímá telefon, číslo průkazu, datum platnosti a skupiny oprávnění; úplný příklad je v části „Platnost a skupiny řidičského průkazu“ níže.
Ověření přijímá `{ "verified": true }` a vyžaduje kompletní, platné údaje průkazu. Změna těchto údajů automaticky zruší předchozí
ověření; samotná změna telefonu ho zachová. Telefon a průkaz jsou volitelné,
aby zůstal funkční stávající registrační a rezervační formulář.

Platbu založte například s tělem
`{ "reservationId": "UUID rezervace", "kind": "RENTAL", "method": "SIMULATED", "amount": 1000 }`.
Pro kauci použijte `kind: "DEPOSIT"`; její dohodnutou výši nejprve nastavte u auta podle části níže. Metody jsou `SIMULATED`, `CASH` a `BANK_TRANSFER`.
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

### Dohodnutá kauce a položky vyúčtování

Administrátor nastavuje `depositAmount` při vytvoření nebo úpravě auta přes
`POST /api/fleet` nebo `PATCH /api/fleet/:id`. Částka je ve stejné měně jako cena
nájmu a výchozí hodnota je 0. Nabídka rezervace obsahuje `depositAmount`;
rezervace si uloží neměnný `depositAmountSnapshot`. Změna kauce u auta proto
nezmění existující rezervace, ale zneplatní starou nepotvrzenou nabídku.
Migrace u starých rezervací převezme aktuálně drženou kauci z plateb, případně 0;
tuto historickou výchozí hodnotu nelze považovat za doklad původního souhlasu.

Dodatečné položky vyúčtování vytváří administrátor:

- `POST /api/reservations/admin/:id/charges` s tělem například
  `{ "kind": "FUEL", "description": "Doplnění paliva", "amount": 300 }`.
- Druhy položek jsou `LATE_RETURN`, `FUEL`, `DAMAGE`, `ACCESSORY` a `OTHER`.
- `GET /api/reservations/:id/charges` zobrazí položky vlastníkovi rezervace nebo administrátorovi.
- `PATCH /api/reservations/admin/:id/charges/:chargeId/void` položku stornuje.
  Pokud by po stornu vybrané nájemné převyšovalo nový účet, nejprve vraťte příslušnou
  část platby přes endpoint pro refundace. Stornovaná položka zůstává v historii.
- `GET /api/payments/reservations/:id/statement` vrátí původní cenu nájmu,
  součet platných příplatků, celkový účet, zaplacené nájemné, dohodnutou a drženou
  kauci i zbývající částky. Přístup má vlastník rezervace nebo administrátor.

Nájemné lze vybírat do výše ceny nájmu včetně platných příplatků. Kauce se vede
samostatně a její aktuálně držený součet nesmí přesáhnout odsouhlasenou částku.
Refundace snižují příslušný zůstatek. Příplatky se zadávají ručně; backend je
automaticky nevypočítává z pozdního vrácení nebo stavu paliva. Po vrácení auta lze kauci výslovně započíst na aktivní příplatek přes
`POST /api/payments/:depositPaymentId/deposit-applications` s tělem
`{ "chargeId": "UUID položky", "amount": 1000 }`. Operace vyžaduje administrátora,
zaplacenou kauci a dokončenou rezervaci. Započtení snižuje drženou kauci a zvyšuje
uhrazenou část účtu; nemění původní platbu ani cenu rezervace. Částku nelze zároveň
refundovat nebo použít znovu. `depositApplied` ve výpisu ukazuje součet aktivních
započtení. Zbývající kauce se vrací stávajícím endpointem pro refundace.

Historii zobrazí `GET /api/payments/reservations/:reservationId/deposit-applications`
vlastníkovi rezervace nebo administrátorovi. Administrátor může chybné započtení
stornovat přes `PATCH /api/payments/deposit-applications/:id/void`; částka se tím
vrátí do zůstatku kauce a opět vznikne dluh na účtu. Před stornem příplatku je nutné
stornovat jeho započtení. Historie započtení se nemaže.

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

Změna čísla, data platnosti nebo skupin zruší dosavadní ověření. Administrátor může
ověřit pouze průkaz s uvedeným číslem, alespoň jednou skupinou a datem platnosti,
které ještě neuplynulo. Podporované skupiny jsou `AM`, `A1`, `A2`, `A`, `B1`, `B`,
`BE`, `C1`, `C1E`, `C`, `CE`, `D1`, `D1E`, `D`, `DE` a `T`.
Při migraci se stará ověření zruší, protože dosud neobsahovala platnost a skupiny;
po doplnění údajů je administrátor ověří znovu. Předání auta vyžaduje zákaznický účet a ověřený průkaz obsahující skupinu B,
platný v den skutečného předání podle `BUSINESS_TIME_ZONE`. Neúspěšná kontrola
vrátí HTTP 409 a nezmění stav auta ani rezervace.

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
Storno nevrací platby automaticky; administrátor vypořádá zaplacené nájemné a kauci
přes stávající refundace. Platby i historie storen zůstávají dohledatelné.

Entity obsahují názvy databázových cizích klíčů, kontrol a výjimek proti překryvu.
Ručně spravované indexy jsou označené `synchronize: false`, aby generátor zachoval
jejich původní definici. Databázový regresní test kontroluje, že generátor po
aplikaci migrací nenavrhuje žádnou změnu schématu.

### Zákaznické MCP a změny rezervací

Všech 15 nástrojů je určeno výhradně přihlášenému zákazníkovi. Identita pochází z autentizace, nikoli ze vstupu asistenta. MCP nemůže spravovat flotilu, předávat/vracet auta, ověřovat průkazy, měnit role, inkasovat platby nebo provádět refundace. Backend zatím nemá poskytovatele online platebních odkazů; platební nástroje čtou skutečné záznamy.

Před převzetím lze změnit termín budoucí rezervace se stejným autem a pobočkami. Převzatou výpůjčku lze pouze prodloužit, dokud její původní konec neuplynul. Nejprve se volá `quote_reservation_change`; klient ukáže původní i nové termíny, novou celkovou cenu, rozdíl ceny a zachované podmínky. Po výslovném souhlasu zákazníka volá `change_reservation` s přesným otiskem a cenou. Backend pod zámky znovu kontroluje stav, dostupnost, servis, návaznost poboček a otevírací dobu. Nabídka auto neblokuje.

Zůstává sjednaná denní sazba, měna, kauce, sazby doplatků i původní celkový limit kilometrů; prodloužení samo nepřidává kilometry. Změna ceny neinkasuje platbu ani automaticky nevrací přeplatek. Po ztracené odpovědi klient nejprve načte detail rezervace; opakované použití staré nabídky se odmítá.

Nová migrace `AddReservationAmendments` přidává neměnnou historii potvrzených dodatků. Změna ceny vyžaduje odpovídající dodatek v téže databázové transakci; ostatní sjednané podmínky dál chrání databázové triggery. Migraci aplikujte z kořene pomocí `pnpm db:migrate` (vývojový start ji také spouští).
