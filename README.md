# Hurtz

## První spuštění

### Požadavky
- Node.js 22+, Corepack
- Docker Desktop s Docker Compose

### 1. Nainstalujte závislosti

```bash
corepack enable
pnpm install
```

### 2. Vytvořte lokální konfiguraci

```bash
cp .env.example .env
```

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

Migrace jsou v `apps/backend/src/database/migrations/`. Spravují tabulky, cizí klíče, indexy a případné nutné převody starších dat. Struktura se nemění pomocí seedu ani automaticky při startu backendu (`synchronize: false`).

### 4. Založte administrátora – samostatný krok

Pro správu flotily odkomentujte v `.env` položky `SEED_ADMIN_EMAIL` a `SEED_ADMIN_PASSWORD` a nastavte vlastní dostatečně silné heslo. Poté:

```bash
pnpm db:seed:admin
```

Tento příkaz **pouze vytvoří administrátorský účet**, pokud ještě neexistuje. Heslo existujícího administrátora nemění. Administrátorský účet nevzniká při migracích.

### 5. Volitelné demo pobočky a vozidla

```bash
pnpm db:seed:demo
```

Vloží ukázkové pobočky a vozidla s VIN. Příkaz **nevytváří žádné uživatele**, nepřepisuje existující záznamy a lze jej opakovat. V produkčním režimu je zakázán.

Pokud chcete prázdnou databázi, **demo seed přeskočte**. Reálná vozidla pak založte přes administrátorské API.

### 6. Spusťte aplikaci

```bash
pnpm dev
```

Případně jednotlivě: `pnpm dev:backend` a `pnpm dev:frontend`.

- Frontend: http://localhost:5173
- Backend: http://localhost:3000
- Swagger: http://localhost:3000/api/docs
- Health check: http://localhost:3000/api/health
- MCP endpoint: http://localhost:3000/mcp

### MCP pro externí ChatGPT klienty

Hurtz poskytuje samostatné MCP rozhraní na `/mcp`. Integrovaný chat a přímé
volání OpenAI API nejsou součástí backendu a není potřeba `OPENAI_API_KEY`.

Nástroje MCP:
- `search_vehicles`: dostupnost a filtrování vozidel
- `quote_reservation`: aktuální cenová nabídka se serverovým otiskem
- `create_reservation`: vytvoření rezervace s potvrzenými podmínkami nabídky
- `cancel_reservation`: storno vlastní rezervace

Zápisové nástroje musí externí MCP klient vyžadující souhlas uživatele
prezentovat k potvrzení před voláním. MCP nyní vyžaduje přihlašovací
cookie Hurtzu; pro připojení běžným účtem ChatGPT bude nutné dořešit
OAuth propojení účtu a veřejně dostupné HTTPS.

### Kontroly projektu

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

### E2E testy (destruktivní)

Spouštějte pouze nad **samostatně vytvořenou** databází `hurtz_test`:

```bash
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

### Zastavení databáze

```bash
pnpm db:down
```

**Pozor:** `docker compose down -v` navíc nevratně odstraní celý lokální databázový volume.
