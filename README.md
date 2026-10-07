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
docker compose up -d postgres
```

### 4. Spuštění databázových migrací

```bash
pnpm --filter @hurtz/backend migration:run
```

### 5. Naplnění databáze ukázkovými daty

```bash
pnpm --filter @hurtz/backend seed
```

### 6. Spuštění backendu a frontendu

```bash
pnpm dev
```

Po spuštění jsou dostupné:

- Frontend: `http://localhost:5173`
- Backend: `http://localhost:3000`
- Swagger: `http://localhost:3000/api/docs`
- Health check: `http://localhost:3000/api/health`
- MCP endpoint: `http://localhost:3000/mcp`

## Další příkazy

```bash
pnpm build
pnpm lint
pnpm typecheck
pnpm test
pnpm format:check
```

### Zastavení databáze

```bash
docker compose down
```

Pro odstranění databázových dat včetně Docker volume:

```bash
docker compose down -v
```