# Hurtz

## Spuštění projektu

### Požadavky

- Node.js 22+
- Corepack
- Docker + Docker Compose

### 1. Instalace závislostí

```bash
corepack enable
pnpm install
```

### 2. Konfigurace prostředí

```bash
cp .env.example .env
```

Výchozí hodnoty v `.env.example` fungují s lokálním PostgreSQL z `docker-compose.yml`.

### 3. Spuštění PostgreSQL

```bash
pnpm db:up
```

### 4. Spuštění databázových migrací

```bash
pnpm --filter @hurtz/backend migration:run
```

### 5. Naplnění databáze ukázkovými daty

```bash
pnpm --filter @hurtz/backend seed
```

### 6. Spuštění aplikace

Backend a frontend současně:

```bash
pnpm dev
```

Nebo samostatně:

```bash
pnpm dev:backend
pnpm dev:frontend
```

Po spuštění jsou dostupné:

- Frontend: `http://localhost:5173`
- Backend: `http://localhost:3000`
- Swagger: `http://localhost:3000/api/docs`
- Health check: `http://localhost:3000/api/health`
- MCP endpoint: `http://localhost:3000/mcp`

### Kontroly projektu

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm build
```

### Bezpečné spuštění integračních testů

E2E testy mažou data. Používejte proto pouze samostatnou databázi s názvem
`hurtz_test` a explicitně potvrďte spuštění destruktivních testů:

```bash
DB_NAME=hurtz_test HURTZ_E2E_ALLOW_DESTRUCTIVE_TESTS=true pnpm test:e2e
```

Databázi `hurtz_test` je nutné nejdříve vytvořit v PostgreSQL.
Při nesprávné konfiguraci se testy odmítnou spustit před migracemi
i mazáním tabulek.

### Zastavení databáze

```bash
pnpm db:down
```

Pro odstranění databázových dat včetně Docker volume:

```bash
docker compose down -v
```
