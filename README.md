# Hurtz

Monorepo (pnpm workspace) s NestJS + TypeORM + PostgreSQL backendem (`apps/backend`) a React + Vite + Web Awesome frontendem (`apps/frontend`).

## Požadavky

- **Node.js** 24.14+ (řada 24 LTS) a **Corepack** (`Dockerfile` používá `node:24-alpine`)
- **pnpm** 11.25.0 (verze je připnutá v kořenovém `package.json`)
- **Docker** s Docker Compose (spuštěný před inicializací databáze)

## Lokální zprovoznění

Všechny příkazy se spouštějí z kořene repozitáře.

### 1. Instalace závislostí

```bash
corepack enable
corepack prepare pnpm@11.25.0 --activate
pnpm install
```

### 2. Konfigurace prostředí

```bash
cp .env.example .env
```

Kořenový `.env` sdílí backend, migrace i seed skripty. Výchozí DB údaje v `.env.example` odpovídají `docker-compose.yml` a slouží pouze pro lokální vývoj.

#### Platební brána Stripe (testovací režim)

Platby kartou jdou přes hostovanou stránku **Stripe Checkout v testovacím režimu**. Bez klíče aplikace použije vestavěnou simulovanou bránu HurtzPay, takže lokální vývoj funguje i bez účtu u Stripe.

1. V [Stripe Dashboardu](https://dashboard.stripe.com/test/apikeys) (přepnutém do _Test mode_) zkopírujte tajný klíč `sk_test_…`.
2. Do kořenového `.env` doplňte `STRIPE_SECRET_KEY=sk_test_…` a restartujte backend. Ostré klíče (`sk_live_…`) aplikace při startu odmítne.
3. Plaťte testovací kartou `4242 4242 4242 4242`, libovolné budoucí datum a CVC. Žádné skutečné peníze se nestrhávají.

Platba se do Hurtz zapíše po návratu z platební stránky, kdy si ji backend ověří přímo u Stripe. Volitelně lze zapnout i webhook (zapíše platbu, i když se prohlížeč nevrátí):

```bash
stripe listen --forward-to localhost:3000/api/payments/stripe/webhook
# vypsaný podpisový klíč uložte do .env jako STRIPE_WEBHOOK_SECRET=whsec_…
```

### 3. Databáze a migrace

```bash
pnpm db:init
```

Spustí PostgreSQL v Dockeru (`docker compose up -d --wait postgres`) a aplikuje pending TypeORM migrace (`synchronize` je vypnuté).

Další databázové příkazy:

```bash
pnpm db:up                                         # spuštění PostgreSQL kontejneru
pnpm db:down                                       # zastavení PostgreSQL (data v volume zůstanou)
pnpm db:migrate                                    # aplikace čekajících migrací
pnpm db:seed                                       # jednorázový demo seed (v development běží automaticky při startu)
pnpm --filter @hurtz/backend migration:generate    # vygenerování nové migrace z entit
pnpm --filter @hurtz/backend migration:revert      # vrácení poslední migrace (pouze lokálně)
```

Úplný reset lokální databáze (smaže všechna data ve volume):

```bash
docker compose down --volumes
pnpm db:init
```

### 4. Spuštění vývojových serverů

```bash
pnpm dev
```

Případně odděleně ve dvou terminálech:

```bash
pnpm dev:backend
pnpm dev:frontend
```

Lokální endpointy:

- Frontend (Vite): `http://localhost:5173` (proxy `/api` a `/mcp` na `localhost:3000`)
- Backend (NestJS): `http://localhost:3000`
- Health check: `http://localhost:3000/api/health`
- Swagger (pouze mimo `production`): `http://localhost:3000/api/docs`
- MCP endpoint: `http://localhost:3000/mcp`

Ověření spojení backendu s PostgreSQL:

```bash
curl --fail http://localhost:3000/api/health
```

## Kontroly projektu a testy

### Formátování, lint, typová kontrola a build

```bash
pnpm format               # automatické formátování (Prettier)
pnpm format:check         # kontrola formátování (CI)
pnpm lint                 # ESLint (backend + frontend)
pnpm typecheck            # TypeScript kontrola (tsc --noEmit / tsc -b)
pnpm build                # produkční build obou aplikací
```

### Unit testy

```bash
pnpm test                 # všechny unit testy (backend node:test + frontend Vitest)
```

Spuštění jednoho testovacího souboru:

```bash
pnpm --filter @hurtz/backend exec node -r ts-node/register --test src/modules/<feature>/tests/<file>.spec.ts
pnpm --filter @hurtz/frontend exec vitest run src/<path>.spec.ts
```

> Backendové unit testy běží přes vestavěný `node:test` runner a globy definované v `apps/backend/package.json`.

### E2E testy backendu

Destruktivní E2E testy vyžadují samostatnou testovací databázi `hurtz_test` a explicitní guard:

```bash
pnpm db:test:prepare
DB_NAME=hurtz_test HURTZ_E2E_ALLOW_DESTRUCTIVE_TESTS=true pnpm test:e2e
```

### Browser UI testy (Playwright)

```bash
pnpm --filter @hurtz/frontend exec playwright install --with-deps chromium
pnpm test:ui:prepare
pnpm test:ui
```

### Kontrola API kontraktu a databázového schématu

```bash
pnpm api:spec             # export openapi.json z backendu (bez databáze)
pnpm api:client           # api:spec + regenerace frontendového Zod klienta (Orval)
pnpm api:check            # selže, pokud je openapi.json nebo generovaný klient neaktuální
pnpm db:schema:check      # ověří shodu TypeORM entit a migrovaného schématu (včetně CHECK/EXCLUDE)
pnpm db:benchmark:search  # benchmark vyhledávacího dotazu nad vozidly
```

### Git hooky a CI

- **Pre-commit hook** (`.husky/pre-commit`): spouští `corepack pnpm check:staged` (`.husky/check-staged.mjs`) nad staged soubory.
- **CI – Quality** (`.github/workflows/quality.yml`): na každý push do `main` a pull request spouští `format:check`, `lint`, `typecheck`, `test`, `api:check`, `build` a Playwright `test:ui` proti PostgreSQL 17.
- **CI – Docker** (`.github/workflows/docker.yml`): sestavuje multi-stage image targets `backend` a `frontend` z kořenového `Dockerfile`.

## Produkční Docker build

```bash
docker build --target backend -t hurtz-backend .
docker build --target frontend -t hurtz-frontend .
```

## Časté technické problémy

- **WebStorm commit hlásí `pnpm: command not found`:** pre-commit hook volá `corepack pnpm`. Na macOS lze bez root oprávnění spustit `mkdir -p "$HOME/.local/bin" && corepack enable --install-directory "$HOME/.local/bin" pnpm` a přidat adresář do `PATH`.
- **Obsazený port `5432`:** v kořenovém `.env` nastavte jiný `DB_PORT` (např. `5433`) a spusťte znovu `pnpm db:init`.
- **Obsazený port `3000`:** ukončete běžící instanci backendu; při změně `PORT` upravte také cíl Vite proxy v `apps/frontend/vite.config.ts`.
- **Selhání přihlášení k PostgreSQL po změně `DB_PASSWORD`:** existující Docker volume si ponechává původní heslo – buď vraťte heslo v `.env`, nebo resetujte volume (`docker compose down --volumes && pnpm db:init`).
