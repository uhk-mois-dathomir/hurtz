# Hurtz architecture

## Goal

Hurtz is a modular-monolith car-rental application. The system keeps one business layer for normal REST requests and AI/MCP actions, so availability and reservation rules are implemented exactly once.

```text
React SPA ───────────────▶ REST controllers ──▶ services ──▶ repositories ──▶ PostgreSQL
   │                                               ▲
   └─ future assistant ─▶ MCP client ─▶ /mcp ─────┘

External MCP client ─────────────────▶ /mcp ──────▶ services
```

## Visual use cases

| UC | Manual UI | AI/MCP counterpart |
| --- | --- | --- |
| Search and filter cars | `/` | `search_vehicles` |
| Vehicle detail | `/vehicles/:id` | search result data / future `get_vehicle` |
| Create reservation | `/reserve/:id` | `create_reservation` |
| Customer reservations | `/reservations` | future `list_reservations` |
| Fleet management | `/admin/fleet` | future admin-only fleet tools |

The first iteration deliberately exposes only the two customer-safe MCP tools. Admin tools must wait for authentication/authorization so an MCP caller cannot bypass the same access rules as REST.

## Backend module boundaries

```text
src/
├── common/            framework-wide filters and helpers
├── config/            validated configuration
├── database/          data source, migrations and seed
├── health/
├── modules/
│   ├── vehicles/
│   ├── reservations/
│   └── fleet/
└── mcp/
```

Rules:

- A controller parses/validates input, calls a service and returns a response DTO.
- Business decisions belong in services.
- Repositories contain queries only and do not implement business rules.
- `reservations` may depend on the public `VehiclesService`; it must not import `VehiclesRepository`.
- `fleet` also uses `VehiclesService` instead of reaching into vehicle persistence.
- MCP depends on exported domain services and never accesses persistence directly.
- No `forwardRef`; a cycle means the module cut needs rethinking.

## Reservation consistency

Two overlapping reservations for the same car are a critical failure. Creation therefore runs inside a transaction:

1. Lock the selected vehicle row with `pessimistic_write`.
2. Re-check that the vehicle is active and available.
3. Query for an overlapping confirmed reservation using the sargable interval predicates `startAt < requestedEnd` and `endAt > requestedStart`.
4. Calculate the total price.
5. Insert the reservation.

Every competing reservation for the same vehicle has to acquire the same row lock, which serializes the check/insert sequence for that car.

## Database

Initial tables:

- `vehicles`
- `reservations`

Important indexes:

- `vehicles (isActive, status)`
- `vehicles (category, dailyRate)`
- `vehicles (branchName)`
- `reservations (vehicleId, startAt, endAt)`
- `reservations (customerEmail, startAt)`

Database constraints protect required values, enum-like values, non-negative money/odometer and a valid reservation interval. `timestamptz` is used for reservation timestamps and `numeric(10,2)` for money.

## Frontend

```text
src/
├── app/
├── features/
│   ├── vehicles/
│   ├── reservations/
│   └── fleet/
└── shared/
```

- TanStack Query owns server state and cache invalidation.
- React Hook Form + Zod validate forms.
- No Redux is needed for the current scope.
- Fleet map uses Leaflet directly; the `useEffect` is justified because Leaflet is an external imperative system.
- Feature APIs are isolated under their feature folders.

The current API types are intentionally isolated under `shared/api` and will be replaced by Orval-generated types/client once the backend contract stabilizes. The generated client must be committed so CI catches API drift.

## MCP

The backend hosts a real MCP Streamable HTTP endpoint at `/mcp` using the official TypeScript SDK v2. The handler builds a fresh `McpServer` for each request and closes over Nest-managed services.

Current tools:

- `search_vehicles`
- `create_reservation`

Write actions require explicit confirmation. Before MCP is exposed outside a trusted development environment, JWT identity/roles must be passed into MCP request context and checked by the same authorization policy as REST.

## AI assistant milestone

The later in-app assistant is a separate module, not part of the LLM transport layer:

```text
integrations/llm/      provider-specific API client
modules/assistant/     chat endpoint, conversation state, audit, tool loop
mcp/                   standard tool protocol over domain services
```

After an AI write, the assistant response will include affected query keys (for example `['fleet']` or `['reservations']`) and the frontend will invalidate them so UI and database state stay visually synchronized.

## External service milestone

Use Open-Meteo as the first explicit external API. A rental search can show forecast context and later the assistant can explain why an SUV or another vehicle category is suitable for the trip. The integration belongs under `integrations/weather/` with separate HTTP client and application-facing service, timeout, retry, cache and a mock for tests.
