# Hurtz

Hurtz is a car-rental SPA built as a **TypeScript modular monolith** with a NestJS backend, React frontend and PostgreSQL database. The project is designed for the UHK MOIS assignment: multiple visual use cases, external integrations and AI control through a custom MCP server.

## Current MVP scope

- Search available cars by rental interval, category, transmission, seats, daily price and branch.
- Vehicle detail.
- Create a reservation with overlap protection.
- Find a customer's reservations by e-mail.
- Admin fleet overview with OpenStreetMap, current vehicle state, location and odometer editing.
- Real MCP endpoint at `POST /mcp` with `search_vehicles` and `create_reservation` tools.
- Swagger/OpenAPI at `/api/docs`.
- PostgreSQL migrations and seed data.
- CI, strict TypeScript, ESLint, Prettier and a pre-commit verification hook.

The next application milestone is authentication/authorization, then the in-app AI assistant that connects to the same MCP endpoint. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Stack

- Node.js 22+
- pnpm workspace
- NestJS + TypeORM
- PostgreSQL 17
- React + Vite
- TanStack Query
- React Hook Form + Zod
- Leaflet + OpenStreetMap
- MCP TypeScript SDK v2

## Repository layout

```text
hurtz/
├── apps/
│   ├── backend/      NestJS REST API + MCP + TypeORM
│   └── frontend/     React SPA
├── docs/              architecture and ADRs
├── docker-compose.yml
├── pnpm-workspace.yaml
└── tsconfig.base.json
```

Backend modules are feature-first. Controllers are thin; business rules live in services; repositories contain persistence queries only. MCP tools call the same services as REST controllers and never access repositories or the database directly.

## Local development

1. Enable pnpm through Corepack and install dependencies:

   ```bash
   corepack enable
   pnpm install
   ```

2. Create local environment configuration:

   ```bash
   cp .env.example .env
   ```

3. Start PostgreSQL:

   ```bash
   docker compose up -d postgres
   ```

4. Apply migrations and seed demo vehicles:

   ```bash
   pnpm --filter @hurtz/backend migration:run
   pnpm --filter @hurtz/backend seed
   ```

5. Start backend and frontend together:

   ```bash
   pnpm dev
   ```

- Frontend: `http://localhost:5173`
- Backend: `http://localhost:3000`
- Swagger: `http://localhost:3000/api/docs`
- Health: `http://localhost:3000/api/health`
- MCP: `http://localhost:3000/mcp`

## Useful commands

```bash
pnpm build
pnpm lint
pnpm typecheck
pnpm test
pnpm format:check
```

## MCP tools

### `search_vehicles`

Searches available vehicles for a concrete rental interval and optional filters. It uses the same availability service as the React UI.

### `create_reservation`

Creates a reservation only when `confirmed: true`. The explicit confirmation flag is intentional: write actions initiated by an AI must not silently mutate application state.

## Important implementation rules

- `strict: true` and `noUncheckedIndexedAccess: true`.
- No `any`; untrusted input is validated at HTTP/MCP boundaries.
- No `synchronize: true`; the schema is migration-driven from day one.
- No `SELECT *`; repositories select the fields they need.
- Reservation overlap is checked inside a transaction after acquiring a pessimistic row lock on the vehicle.
- TanStack Query owns server state; React local state is only for local UI state.
- `useEffect` is used for the Leaflet map because it synchronizes React with an external imperative API.
- MCP tools call services, not repositories.

## Planned milestones

1. JWT/httpOnly-cookie authentication and `CUSTOMER` / `ADMIN` roles; protect `/api/fleet` and the admin route.
2. AI `assistant` module with chat panel, LLM client, MCP client and audit log; invalidate TanStack Query keys after AI writes.
3. External weather integration (Open-Meteo) for trip context / vehicle recommendations.
4. OpenAPI client generation with Orval and replacement of the temporary handwritten frontend API types.
5. Integration/e2e tests with PostgreSQL Testcontainers and one Playwright happy-path scenario.