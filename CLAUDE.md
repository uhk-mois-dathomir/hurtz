# Hurtz – instructions for coding agents

These rules are mandatory for all changes in this repository. Keep `AGENTS.md` and `CLAUDE.md` byte-for-byte identical.

## Project purpose

Hurtz is a car-rental Single Page Application. The application includes customer-facing vehicle search, filtering and reservations, plus administration of the vehicle fleet with location/map data, odometer values and vehicle state. AI control is exposed through a real MCP server and must use the same business services as the REST API.

## Required architecture

- Use one repository and a pnpm workspace.
- Use TypeScript across backend and frontend.
- Keep the application a modular monolith. Do not introduce microservices without an explicit requirement.
- Backend: NestJS + TypeORM + PostgreSQL.
- Frontend: React + Vite + React Router.
- Server state: TanStack Query.
- Design system: Web Awesome (`@awesome.me/webawesome`). See the rules under "Web Awesome".
- Forms: React Hook Form + Zod.
- Database runs in Docker for local development.
- API style: REST + OpenAPI/Swagger.
- Database schema is migration-driven. Never use `synchronize: true` for normal development or production.
- MCP is a real protocol endpoint, not a helper abstraction pretending to be MCP.

### Repository structure

```text
apps/
  backend/
  frontend/
```

Use a hybrid structure on the backend: organize primarily by feature/domain, then split each feature into clear technical layers. Do not use one global `controllers/`, `services/` or `repositories/` directory for all domains. The frontend remains feature/domain oriented.

Backend `src/` layout:

```text
apps/backend/src/
  common/
    database/
    dto/
    filters/
    http/
    security/
    testing/
    time/
    types/
    validation/
  config/
  database/
    migrations/
    scripts/
    seeds/
    tests/
    data-source.ts
  integrations/
    <integration>/
      clients/
      controllers/
      dto/
      services/
      tests/
      <integration>.module.ts
  openapi/           # published contract: Swagger document factory and spec export
  modules/
    mcp/               # OAuth/cookie authenticated MCP tools for external AI clients
    oauth/             # OAuth 2.1 authorization, PKCE, grants and client registration
    health/            # operational health endpoint
    maintenance/       # scheduled data retention and cleanup
    <feature>/
      controllers/
      domain/         # pure domain rules/policies when applicable
      services/
      repositories/   # only when the feature owns persistence queries
      entities/       # only when the feature owns persistence entities
      dto/
      tests/
      <feature>.module.ts
  app.module.ts
  main.ts
```

Keep each domain self-contained. For example:

```text
modules/reservations/
  controllers/
    reservations.controller.ts
  domain/
    rental-policy.ts
    reservation-helpers.ts
    reservation-quote-fingerprint.ts
  services/
    reservations.service.ts
    reservation-quote.service.ts
    reservation-change.service.ts
    rental-lifecycle.service.ts
    vehicle-blocks.service.ts
  repositories/
    reservations.repository.ts
    vehicle-blocks.repository.ts
  entities/
    reservation.entity.ts
    vehicle-block.entity.ts
  dto/
  tests/
  reservations.module.ts
```

Feature folders may omit layers they do not need. Do not create empty placeholder directories or `.gitkeep` files only to mirror the template.

Frontend features follow this shape when applicable:

```text
features/<feature>/
  api/
  components/
  hooks/
  pages/
  schemas/
  index.ts
```

### Commands

Run from the repository root. Use these instead of ad-hoc commands. If a script is missing, add it to the root `package.json` (delegating to the workspace package) rather than inventing a one-off command.

```text
pnpm install                                   # install dependencies
pnpm db:up                                     # start PostgreSQL in Docker (docker compose up -d postgres)
pnpm db:down                                   # stop local PostgreSQL
pnpm db:init                                   # db:up + db:migrate (schema only, no demo data)
pnpm db:migrate                                # apply pending migrations
pnpm db:seed                                   # one-time demo fleet seed (also runs automatically in development)
pnpm db:schema:check                           # fail if entities and migrated schema have drifted
pnpm dev                                       # backend + frontend in parallel
pnpm dev:backend                               # NestJS in watch mode
pnpm dev:frontend                              # Vite dev server
pnpm format:check                              # Prettier check
pnpm lint                                      # ESLint (backend + frontend)
pnpm typecheck                                 # tsc --noEmit (backend + frontend)
pnpm test                                      # unit tests (backend + frontend)
pnpm db:test:prepare                           # create the hurtz_test database if missing
DB_NAME=hurtz_test HURTZ_E2E_ALLOW_DESTRUCTIVE_TESTS=true pnpm test:e2e  # destructive e2e; guard refuses any other DB
pnpm build                                     # production build of both apps
pnpm api:spec                                  # export openapi.json from the backend (no database needed)
pnpm api:client                                # api:spec + regenerate the frontend Zod contract
pnpm api:check                                 # fail if the committed contract or generated client is stale
pnpm --filter @hurtz/backend migration:generate         # writes <timestamp>-AutoMigration.ts; rename it
pnpm --filter @hurtz/backend migration:revert           # revert the last migration (local only)
```

Single tests:

```text
pnpm --filter @hurtz/backend exec node -r ts-node/register --test src/modules/<feature>/tests/<file>.spec.ts
pnpm --filter @hurtz/frontend exec vitest run src/<path>.spec.ts
```

Backend unit tests use the Node.js `node:test` runner (not Jest). `pnpm test` runs only the explicit globs in `apps/backend/package.json`; a spec outside those globs never runs, so extend the list when adding a new test location.

### Runtime wiring

- The single `.env` lives at the repository root; backend, migration and seed scripts load it from there.
- Backend startup runs pending migrations itself (`database/initialize-data-source.ts`, serialized with a PostgreSQL advisory lock). In `development` it then runs the idempotent demo fleet seed.
- REST controllers are served under the `/api` global prefix. Keep `main.ts` focused on application bootstrap and middleware/route wiring: OAuth endpoints, their HTML consent/registration pages, `/.well-known/*` metadata and the `/mcp` endpoint live in dedicated route registrars (`modules/oauth/oauth-http.routes.ts` and `modules/mcp/mcp-http.routes.ts`), request correlation/logging middleware lives in `common/http/request-context.middleware.ts`, and raw Express routes format errors with `sendProblem` (`common/http/problem-details.ts`).
- In `production`, `/mcp` accepts only OAuth bearer tokens; session-cookie MCP access works only in `development`/`test`. OAuth routes exist only when both `MCP_PUBLIC_URL` and `MCP_OAUTH_ISSUER` are set.
- Swagger (`/api/docs`) is disabled in `production`.
- The Vite dev server proxies `/api` and `/mcp` to `localhost:3000`. The `Dockerfile` builds `backend` and `frontend` (static nginx) targets; in deployment (Helm chart `hurtz` in `uhk-mois-dathomir/helm-charts`, exposed through Pangolin) the frontend nginx proxies `/api`, `/oauth`, `/.well-known` and `/mcp` to the backend and passes `X-Forwarded-*` through unchanged. CI deploys `main` via `helm upgrade --install` on a self-hosted runner (`.github/workflows/docker.yml`).
- The pre-commit hook runs `corepack pnpm check:staged` (`.husky/check-staged.mjs`).

## Module boundaries

- `common/` must not depend on domain modules, integrations or MCP.
- `integrations/` may depend on `common/`, but must not depend on domain modules.
- A domain module may depend on `common/`, integrations and another module only through that module's exported service/API.
- A domain module must never reach into another module's repository or internal entity implementation.
- `mcp` may call exported domain services.
- Domain modules must not depend on `mcp`.
- Public backend module API is defined through `exports` in `@Module`.
- Avoid cyclic module dependencies. `forwardRef` is a warning that module boundaries are probably wrong; prefer extracting a shared module or using events.
- On the frontend, import another feature through its public `index.ts` when such an API exists.

## Backend layering

Use the flow:

```text
Controller -> Service -> Repository -> PostgreSQL
```

- Controllers stay thin: parse/validate input, call a service and return a response.
- Business logic belongs in services. Split large domain areas into focused, single-responsibility services (for example `ReservationsService`, `ReservationQuoteService`, `ReservationChangeService`, `RentalLifecycleService` and `VehicleBlocksService`) rather than growing a single god-service.
- Export specialized services directly from their module and inject them where needed; do not maintain pass-through facade methods on a parent service only to forward calls.
- Share intra-module domain policies, lookup helpers, quote fingerprints and audit helpers inside `<feature>/domain/` (for example `rental-policy.ts`, `reservation-helpers.ts` with `findReservationOrThrow` / `findCustomerReservationOrThrow` / `recordOptionalAdminAudit`, and `reservation-quote-fingerprint.ts`) across a feature's split services instead of duplicating lookup or ownership checks.
- Decompose multi-step service operations (validation, locking, pricing, state transitions, persistence, audit) as well as complex repository queries and integration client calls (such as `VehiclesRepository` public search and `WeatherClient` forecast parsing) into small private helper methods with descriptive verb names so public entry points read as high-level workflows.
- Demarcate transactions declaratively on service methods with `@Transactional()` (or `@Transactional<TransactionalAdapterTypeOrm>({ isolationLevel: ... })`). Do not inject `TransactionHost` into services or wrap service bodies in `txHost.withTransaction(...)`.
- Repositories contain persistence queries only. No business rules in repositories.
- Keep custom repositories thin and consistent across modules. Encapsulate `this.txHost.tx.getRepository(Entity)` inside a private `get repository()` getter (and shared locking options in private getters such as `get readLock()`) instead of repeating `txHost.tx.getRepository(...)` in query methods.
- Do not return TypeORM entities directly from controllers. Map them to response DTOs via static `ResponseDto.fromEntity(...)` factory methods.
- Foreign keys between modules are allowed in the database, but application access to another module's data goes through that module's public service.

## External MCP integration

The user converses with ChatGPT or another external MCP host. Hurtz exposes tools, not an embedded LLM or internal chat.

```text
External MCP client -> MCP tools -> Domain services -> Repositories -> PostgreSQL
```

- MCP tools must call exported domain services and never access repositories directly.
- Separate MCP protocol/server lifecycle (`McpService`) from tool registrars (`CustomerMcpTools` in `modules/mcp/services/customer-mcp-tools.ts` and `AdminMcpTools` in `modules/mcp/services/admin-mcp-tools.ts`). Share tool annotations (`MCP_ANNOTATIONS`), empty input schemas (`emptyObjectInput`) and result formatting helpers (`jsonResult`) via `modules/mcp/services/mcp-tool-helpers.ts`.
- Validate tool input with Zod, reusing domain validation constants and patterns from DTOs so REST and MCP enforce identical limits, and derive customer identity from the authenticated server context.
- Publish read-only `list_branches`, `get_vehicle_details`, `search_vehicles`, `quote_reservation`, `list_my_reservations`, `get_reservation_details`, `get_my_profile`, `get_my_driver_readiness`, `get_reservation_statement`, `list_reservation_payments`, `get_rental_instructions`, `list_handover_reports` and `quote_reservation_change` separately from write tools (`create_reservation`, `cancel_reservation`, `update_my_profile`, `change_reservation`, `report_after_hours_return`, `submit_handover_report`).
- Do not expose administrator-only vehicle GPS, mileage, operational status or other fleet-private fields in public MCP responses.
- Administrator MCP tools (`admin_*`, `modules/mcp/services/admin-mcp-tools.ts`) are listed and executed only for `ADMIN` accounts; customer self-service tools are available to both `CUSTOMER` and `ADMIN` accounts (strictly scoped to the caller's own account and reservations). They call the same exported services as the admin REST controllers (covering dashboard, fleet, photos, customers, driver profiles/readiness, vehicle availability, quotes, reservations, changes, cancellations, pick-up/return/no-show, customer hand-over reports, billing reads and staff-confirmed cash/bank-transfer payments) and pass `AuditSource.MCP` to every write. Card payments (Stripe Checkout or the demo gateway) and refunds/refund-voids remain web-only for safety; never request card numbers, CVV, passwords or tokens over MCP.
- Reservation detail/list queries must derive ownership from the authenticated customer and return no foreign bookings.
- Mark write tools accurately for MCP-host approval; clients must obtain explicit user consent before calling them.
- Never trust a model-supplied boolean confirmation as proof of user consent.
- Revalidate quoted terms, enforce transactional booking rules, and audit successful writes.
- Do not reintroduce an embedded AI chat or provider-specific LLM dependencies without a requirement.

## General clean code

- Names do most of the documentation work.
- Function names are verbs, e.g. `findAvailableVehicles`.
- Boolean names start with `is`, `has` or `can` when applicable.
- Keep functions small and single-purpose.
- Prefer early returns over deep nesting.
- No magic values. Put meaningful numbers and strings into named constants or enums, and share cross-cutting constants from a single source of truth (such as `SWAGGER_SESSION_SECURITY_SCHEME`, `MAX_MONEY_AMOUNT`, `DEFAULT_BUSINESS_TIME_ZONE` and `buildSessionCookieOptions`).
- Reuse shared domain-independent helpers in `common/` instead of re-implementing them across modules: money rounding and cent conversion (`roundMoneyAmount`, `toMoneyCents`, `fromMoneyCents` in `common/validation/money.ts`), business time zone resolution (`getBusinessTimeZone` in `common/time/time-zone.ts`), SHA-256 hex hashing (`sha256Hex` in `common/security/hash.ts`) and PostgreSQL error inspection (`common/database/postgres-errors.ts`).
- Encapsulate entity state predicates on the entity itself (such as `vehicle.isBookable()`) rather than repeating compound status and flag checks across services.
- Remove dead service methods, unused repository queries, unused test providers and empty directories immediately when refactoring.
- Comments explain **why**, not **what** the code obviously does.
- Apply DRY with restraint. Two similar implementations are not automatically a reason to abstract; wait until the common abstraction is genuinely clear.
- Let ESLint and Prettier own formatting.
- Linting, formatting/type checks and tests should run in CI and appropriate pre-commit checks.
- Preserve existing project conventions unless a change has a clear technical reason.
- Correctness first, then security, then performance and convenience.

## TypeScript

- Keep `strict: true`.
- Keep `noUncheckedIndexedAccess: true`.
- Do not use `any`.
- For unknown/untrusted data, use `unknown` and narrow it safely.
- Validate at system boundaries (HTTP input, MCP input, external APIs). Use one tool per boundary:
  - `class-validator` DTOs for REST request bodies/queries on the backend (works with `ValidationPipe` and Swagger).
  - Zod for MCP tool inputs, raw Express form/body payloads (such as OAuth consent and token revocation), external API responses on the backend, and for forms and REST response validation on the frontend.
- Static TypeScript types are not a substitute for runtime validation.
- Do not use `as` type assertions (other than `as const`) in backend production code. Prefer Zod schema parsing, type guards, `satisfies`, or explicit property assignments instead of generic `keyof` loops that require type casting.
- Use discriminated unions instead of combinations of boolean flags and optional fields for stateful results.

Example:

```ts
type Result = { status: 'ok'; data: Vehicle } | { status: 'error'; message: string };
```

- Prefer immutability: `const`, `readonly` and `as const` where appropriate.
- Prefer utility types such as `Pick`, `Omit` and `Partial` over copying interfaces.
- Run independent asynchronous operations concurrently with `Promise.all` instead of awaiting them sequentially or in a loop.
- Do not leave promises floating. Keep `no-floating-promises` enabled when ESLint configuration supports it.
- Do not weaken a type merely to silence the compiler.

## PostgreSQL and SQL

- Add indexes for foreign keys and important columns used by `WHERE`, `JOIN` and `ORDER BY`.
- For compound indexes, choose column order intentionally based on query patterns.
- Consider partial indexes for frequently used filtered subsets.
- Measure performance instead of guessing. Use `EXPLAIN (ANALYZE, BUFFERS)` for important queries.
- A sequential scan on a large table should be investigated, not blindly accepted.
- Never use `SELECT *` in application queries. Select only the columns needed, using explicit column projection lists (such as `VEHICLE_SELECT`) on single-row lookups as well as list queries.
- Propagate `includeTotal` from `PaginationQueryDto` through services into repository page queries so count-free navigation skips `COUNT(*)` when a total is not requested.
- Centralize PostgreSQL error code and constraint name checks in `common/database/postgres-errors.ts` (`hasDatabaseErrorCode`, `isUniqueViolation`, `isExclusionViolation`, `isForeignKeyViolation`, `isSerializationFailure`, `getDatabaseConstraintName`) rather than inspecting raw driver errors inline.
- Avoid ORM N+1 queries and duplicate lookups on the same request path. Load related data with joins or batching.

Bad:

```ts
for (const reservation of reservations) {
  await vehicleRepository.findBy({ id: reservation.vehicleId });
}
```

Better: load required vehicles in one query/batch.

- Keep predicates sargable. Do not wrap indexed columns in functions unnecessarily.
- Prefer range predicates instead of patterns such as `WHERE date(created_at) = ...` when an index on `created_at` should be usable.
- OFFSET pagination becomes expensive for large offsets. Use keyset/cursor pagination for large datasets.
- Batch writes. Use `INSERT ... ON CONFLICT` for upserts and `COPY` for very large imports when appropriate.
- Prefer `EXISTS` instead of `COUNT(*) > 0` for existence checks.
- Keep transactions short.
- Never perform external HTTP calls inside database transactions.
- Put integrity rules into the database as well as application validation: `NOT NULL`, `UNIQUE`, `FOREIGN KEY`, `CHECK`, `EXCLUDE` where applicable.
- Use `timestamptz` for timestamps that represent real-world instants.
- Use `numeric` for money when a decimal database representation is required.
- Use UUID or bigint identifiers consistently according to the existing model.
- Manage schema changes only with migrations.
- Never enable TypeORM `synchronize: true` in production.
- Do not edit a migration that has already been shared/applied; create a new migration.
- Configure connection pooling deliberately.

## Web Awesome

Web Awesome is the frontend design system. It owns the design tokens, the native element
styles and the layout utilities; this application only adds the recipes specific to Hurtz.

- `src/shared/webawesome/webawesome.ts` imports the theme stylesheet and cherry-picks every
  custom element the application uses. Register a new component there, not in a feature file.
- Theme classes live on `<html>` in `index.html` (`wa-theme-default wa-palette-default
wa-brand-yellow wa-dark`).
- Form controls stay native (`<input>`, `<select>`, `<textarea>`, `<button>`) and are styled by
  Web Awesome's native styles plus its modifier classes (`wa-brand`, `wa-filled`, `wa-outlined`,
  `wa-size-*`). React Hook Form binds them directly, and the form-associated `wa-*` controls are
  not used. A link that looks like a button also carries `wa-button`.
- Structural and feedback widgets are `wa-*` custom elements: `wa-page` for the shell, plus
  `wa-card`, `wa-callout`, `wa-dialog`, `wa-tag`, `wa-tab-group`, `wa-pagination`, `wa-scroller`,
  `wa-carousel`, `wa-spinner`, `wa-divider`, `wa-icon` and friends.
- Custom elements never self-close: `<wa-icon></wa-icon>`, never `<wa-icon />`.
- Layout comes from the utilities (`wa-stack`, `wa-cluster`, `wa-grid`, `wa-split`, `wa-flank`
  plus `wa-gap-*`) before any hand-written flexbox or grid.
- Hurtz palette, local font faces and application dimensions are defined as `--wa-*` tokens in
  `theme.css`. Recipes in `styles.css` read those tokens; explicit media-query breakpoints are
  allowed. Prefer semantic colours over palette tints.
- Icons are Font Awesome Free through `<wa-icon name="…">`, resolved from the Font Awesome CDN.
  Never use an emoji or a text glyph (`←`, `→`) as an icon.
- `<wa-breadcrumb>` crashes under happy-dom and is not used.

### Page layout and navigation

- Operational pages open with `<PageHeader>`: a plain `<h1>`, one supporting line, and the
  page's primary actions opposite it. The public `/about` page may use the approved industrial
  display heading and garage hero. Keep operational forms and data pages compact.
- Customer sections live in the header bar. Administration lives in `<wa-page>`'s `navigation`
  slot, which renders as a persistent sidebar on desktop and as the component's own drawer on
  mobile. It is filled only for `ADMIN` accounts, so `--menu-width` stays `auto` for everyone
  else and the empty column collapses. The `data-toggle-nav` button is rendered only when that
  slot has content.
- Headings use local Barlow Condensed through the theme. Shared operational scales in
  `styles.css` are `h1` = `3xl`, `h2` = `2xl`, `h3` = `xl`; only the public home hero uses the
  larger responsive display token. Body copy uses local Inter.
- A price and its unit use the `.price` recipe, with `.price-large` on the amount where it is the
  headline figure. `formatMoney` renders the currency through `Intl`, so Czech reads `690 Kč`.
- Catalogue cards sit on `grid-auto-rows: 1fr` with `::part(body)` as a flex column, so the price
  and the actions line up across a row however the titles wrap.
- Form fields align along their top edge (`align-items: start` on `.form-grid` / `.filter-grid`),
  so a field showing a validation error never pushes its neighbours out of line. `.field-error`
  reserves one line of height to stop the layout jumping. A form's submit button belongs outside
  the field grid, on a row of its own.

### Card payments: Stripe test mode and the simulated fallback

Cards are a way to take a `CARD` payment, not a payment method of their own: the only methods are
`CARD`, `CASH` and `BANK_TRANSFER`. `GET /api/payments/card-gateway` tells the client which of two
gateways is active.

- **Stripe Checkout (test mode)** is used when `STRIPE_SECRET_KEY` is set. Environment validation
  accepts only `sk_test_`/`rk_test_` keys, so a deployment can never charge a real card. The vendor
  adapter lives in `integrations/stripe` (`StripeClient` transport, `StripeCheckoutService` with
  Zod-validated responses and webhook signature verification); `CardCheckoutService`
  (`modules/payments`) owns the flow.
- `POST /api/payments/checkout-sessions` validates the amount against the ledger, then opens a hosted
  payment page. The return address is built from the configured `CORS_ORIGIN` list plus a local
  `returnPath`; never accept a caller-supplied host.
- A payment is recorded only after Stripe confirms it, read back from the Stripe API: on the browser
  return (`POST /api/payments/checkout-sessions/:sessionId/confirm`, rendered by
  `CheckoutReturnNotice`) and, when `STRIPE_WEBHOOK_SECRET` is set, from the signed webhook
  `POST /api/payments/stripe/webhook`. Never trust an amount, status or reservation from the browser
  or from an unverified event body.
- `payments.provider`/`providerReference` hold the gateway reference under a unique index, so the
  browser return and the webhook book one checkout exactly once.
- Money that can no longer be booked (balance settled meanwhile, price changed, booking closed) is
  refunded at Stripe and reported as `REFUNDED`, never silently kept.
- Refunding a gateway payment sends the money back through Stripe first (outside the database
  transaction, with an idempotency key) and books the ledger refund second. Such a refund cannot be
  voided (`REFUND_VOID_GATEWAY`).
- **Simulation fallback:** without a Stripe key, `PaymentGatewayDialog` (`features/payments`) is a
  deliberately fake gateway. It must stay unmistakably labelled as a simulation, card details never
  leave the component, and only the reservation and the amount reach `POST /api/payments/card`.
  Once Stripe is configured that endpoint is refused (`CARD_SIMULATION_DISABLED`), otherwise a
  booking could be marked as paid without money moving.
- In both modes customers may pay only their own booking by card (`CardPaymentButton`), and only the
  exact remaining balance the server reported; a stale amount is rejected with
  `PAYMENT_AMOUNT_CHANGED`. A declined, cancelled or abandoned gateway records nothing.
- Cash and bank transfers are confirmed by an `ADMIN` through `POST /api/payments`
  (`OfficePaymentForm`), which records them as paid at once; staff may also take a card through the
  active gateway for a partial amount.
- Payment actions follow the server: show collection only when the statement's
  `canCollectPayment` is true, and never let a customer record cash or transfers.
- Specs do not register the custom elements, so an unregistered `wa-*` element renders its
  slotted light DOM and assertions read that. Drive `<wa-pagination>` through
  `src/test/pagination.ts`; React binds `onwa-*` props with `addEventListener`, so a test can
  dispatch the component's own event.

## React

- Keep state as close as possible to where it is used.
- Compute derived values during render instead of duplicating them in `useState`.
- `useEffect` is for synchronization with external systems. Do not use it for derived values or routine data fetching.
- Use TanStack Query for server state, caching, retry, deduplication and invalidation.
- Use React Hook Form + Zod for forms.
- Keep components small and single-purpose.
- Move reusable stateful logic into custom hooks; keep presentation components simple.
- Do not add `memo`, `useMemo` or `useCallback` by reflex. Measure with React Profiler first.
- Use stable IDs as list keys, never array indexes when a stable identifier exists.
- Virtualize genuinely long lists.
- Use `React.lazy` for routes/features where code splitting is useful.
- Prefer composition (`children`) over deep prop drilling.
- Use Context only for data that changes relatively infrequently and is truly cross-cutting.
- Keep frontend/backend API contracts synchronized through OpenAPI code generation when that layer is introduced; do not share TypeORM entities with the frontend.
- Untrusted REST responses must be runtime-validated until generated typed clients replace handwritten clients.

## NestJS

For developers coming from Java/Spring, keep the mapping intuitive:

- Nest module ≈ Java package/module boundary.
- `@Controller` ≈ `@RestController`.
- `@Injectable` service ≈ `@Service`.
- repository ≈ `@Repository`.

Rules:

- Organize the backend by feature/domain first, then by technical layer inside each feature (`controllers/`, `services/`, `repositories/`, `entities/`, `dto/`, `tests/`). Do not create global domain-mixing layer folders.
- Controllers are thin; services own business logic.
- Use DTO validation globally with:

```ts
new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
});
```

- Never expose entities directly as API responses.
- Use `@nestjs/config` with startup validation. Do not scatter `process.env` reads throughout the codebase.
- Inject required dependencies (`ConfigService`, `AuditService`, rate limiters, domain services) explicitly through constructor DI. Do not mark required dependencies as `@Optional()` with fallback branches in production code; register mocks in unit tests instead.
- Use domain exceptions / HTTP exceptions and a global exception filter for a consistent error contract.
- Use guards for authorization.
- Use interceptors for cross-cutting concerns such as logging/response transformations where appropriate.
- Treat `forwardRef` as an architectural smell, not the default fix for cycles.
- Move slow non-request work such as e-mails or expensive background jobs to a queue such as BullMQ when introduced.
- Never block the Node.js event loop with CPU-heavy synchronous work.
- Use `CacheModule` for frequently read and infrequently changing data when measurement shows it is beneficial.
- Use `Test.createTestingModule` with mocked providers for unit tests, registering only the providers that the system under test actually injects.
- Use Supertest plus real PostgreSQL/Testcontainers for important e2e integration scenarios when the test layer is added.
- Keep a health endpoint using Terminus.
- Use one ORM consistently. This project uses TypeORM; do not introduce Prisma or Drizzle alongside it.
- Handle transactions explicitly with `@Transactional()` on service methods and continue watching for N+1 queries even when using ORM abstractions.

## TypeORM and migrations

- This project uses TypeORM. Do not introduce a second ORM.
- `synchronize` stays disabled.
- `data-source.ts` (in `apps/backend/src/database/`) must remain usable by the TypeORM CLI.
- Generate migrations after schema/entity changes.
- Use timestamp-based TypeORM migration names as generated by the tooling.
- Never rewrite already shared migrations to make history look cleaner.
- Features TypeORM cannot generate (extensions, exclusion constraints, partial indexes) go into a hand-written migration using raw SQL, with a matching `down`.

## API contracts

- REST endpoints expose response DTOs, not persistence entities.
- Keep OpenAPI/Swagger accurate. Use `@ApiCookieAuth(SWAGGER_SESSION_SECURITY_SCHEME)` on session-protected endpoints and `PaginationQueryDto` (or a subclass) on paginated endpoints.
- Add `@ApiProperty` metadata or equivalent Swagger tooling where required so generated schemas do not degrade to `any`. Keep numeric and regex literals directly inside `@ArrayMaxSize(...)` and `@Matches(...)` decorators on `*.dto.ts` classes so the `@nestjs/swagger` AST compiler plugin emits `maxItems` and `pattern` into `openapi.json`.
- Frontend REST contracts are generated with Orval from `openapi.json`, which is exported from the backend. `apps/frontend/src/shared/api/types.ts` re-exports those generated Zod schemas; never hand-copy a DTO shape beside them.
- Regenerate with `pnpm api:client` after changing any DTO or controller response, and commit `openapi.json` together with the generated client. `pnpm api:check` fails when they are stale.
- Generated output under `apps/frontend/src/shared/api/generated/` is excluded from Prettier and ESLint. Do not edit it by hand.
- Map entities to DTOs through static `ResponseDto.fromEntity(...)` methods rather than ad-hoc inline object literals.

## Authentication and authorization

Web authentication uses server-side sessions. Remote MCP clients use OAuth 2.1 bearer access tokens with Authorization Code + PKCE:

- Store the opaque session token only in a secure `httpOnly` cookie. Store only a SHA-256 hash of that token in PostgreSQL; never persist the raw token.
- Passwords are hashed with Node.js `scrypt` and a per-password random salt. Never store or log plaintext passwords.
- Browser session cookies use `SameSite=Strict`; production must set `AUTH_COOKIE_SECURE=true` behind HTTPS.
- Public registration always creates `CUSTOMER`. Admin accounts are created only through the environment-controlled seed workflow; never accept a role from public request data.
- Protect fleet/admin endpoints with `AuthGuard` + `RolesGuard`.
- Customer reservation reads/cancellations derive customer identity from the authenticated session, never from an e-mail/user ID supplied by the request.
- MCP accepts an authenticated Hurtz browser session for same-origin local use, or an OAuth bearer token bound to the configured MCP resource for remote AI assistants. Never accept a raw user ID, role, or customer email as MCP authentication.
- OAuth requires PKCE S256, exact client redirect URI matching, resource binding, one-time authorization codes, explicit account consent, token expiration and refresh rotation. Persist only token hashes.
- MCP read tools require `mcp:read`; reservation creation and cancellation require `mcp:write`. Enforce the scope on the server, not only through descriptions or tool annotations.
- Preserve separation between signup/login and permission grant. Account registration during an OAuth flow never constitutes consent.
- Protect OAuth authorization and registration forms from CSRF and account abuse, and do not log passwords, authorization codes or bearer credentials.
- Keep CORS credentials enabled only for configured origins and preserve CSRF protections when cookie behavior changes.
- Never trust a role or user ID supplied only by frontend request data.

## Errors and logging

- Return a consistent error format using Problem Details / RFC 9457 style (`application/problem+json`). Share `sendProblem`, `getProblemTitle` and `getDefaultProblemCode` from `common/http/problem-details.ts` across `ProblemDetailsFilter`, rate-limit middleware and raw Express routes so all HTTP error responses have the same shape.
- Request validation failures also carry `errors`, a map of property path to messages, produced by `ValidationProblemException`. Keep `detail` populated as well so existing clients stay working.
- Frontend should map server validation errors to forms and other errors to appropriate user feedback.
- Use structured logging when the logging layer is expanded.
- Carry a correlation/request ID through important request paths.
- MCP write actions must carry actor, source and entity identifiers in audit records; add request/tool-call identifiers when reliably available.

## External integrations

- Put each external service behind its own integration module/client.
- Separate low-level HTTP/client concerns from application-facing service behavior.
- Set explicit timeouts.
- Retry only operations where retry is safe; use backoff.
- Cache stable data where useful.
- Provide predictable fallback/error behavior.
- Do not perform external API calls while holding a database transaction open.
- Provide mocks/fakes for tests and local development where practical.

## Testing expectations

- Unit-test business rules in services.
- Mock repositories/providers in focused Nest unit tests.
- Add PostgreSQL-backed integration/e2e tests for important persistence behavior.
- Reservation overlap/concurrency rules deserve database-level integration coverage (see the exclusion constraint below).
- Test that MCP tools call domain services rather than repositories directly.
- Frontend tests use Vitest + React Testing Library when coverage is added.
- Keep at least one Playwright happy-path scenario once end-to-end UI testing is introduced.
- Do not change production logic merely to make a weak test pass.

## Performance rules

- Correctness comes first, then measure before optimizing.
- Avoid N+1 and repeated queries.
- Avoid unnecessary object allocation and repeated computation in hot paths.
- Use batching for database operations.
- Do not add React memoization without evidence from profiling.
- Do not add caches without a clear invalidation strategy.

## Current Hurtz domain expectations

- Vehicle search must support availability for a requested rental interval and relevant filters.
- Reservation creation must prevent overlapping bookings for the same vehicle.
- Concurrency-sensitive reservation checks must remain transactionally safe.
- The database is the source of truth for overlap prevention. Enforce it with a PostgreSQL exclusion constraint (requires the `btree_gist` extension), added via a raw SQL migration, for example:

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE reservation
  ADD CONSTRAINT reservation_no_overlap
  EXCLUDE USING gist (
    vehicle_id WITH =,
    tstzrange(start_at, end_at, '[)') WITH &&
  )
  WHERE (status <> 'cancelled');
```

Adapt table/column names and the status condition to the actual model; cancelled reservations must not block new bookings. The reservation service may run a friendly pre-check, but it must also translate the constraint violation (SQLSTATE `23P01`) into a domain conflict error instead of leaking a database error.

- Fleet administration owns operational vehicle state such as status, location and odometer values.
- The reservation module owns the rental lifecycle. Pick-up changes the vehicle from `AVAILABLE` to `RENTED`; return changes it back to `AVAILABLE` and completes the reservation.
- Record actual pick-up/return timestamps and odometer values. Odometer values must never decrease, and a return requires a prior pick-up.
- Generic fleet editing must never set or clear `RENTED`; only the reservation pick-up/return workflow may transition that state.
- Pick-up/return updates spanning reservation and vehicle state must run in one database transaction with pessimistic locking.
- Money uses explicit decimal-safe handling; do not rely on JavaScript floating-point arithmetic for financial calculations without deliberate conversion/rounding rules.
- The server owns every balance. The net rental amount paid is defined once in PostgreSQL (`reservation_rental_paid()`); `reservations/domain/reservation-balance.ts` turns it into the amount due, remaining amount, overpayment and payment status. A cancelled or no-show booking owes no rent, so anything paid for it is an overpayment to refund. Clients render `PaymentStatementDto` and the reservation `balance` and never add up payments themselves.
- `bookedTotalPrice` keeps the price accepted at booking and is immutable (trigger); `totalPrice` follows date changes, so the statement can show the price change.
- The rental office books, reschedules and cancels on a customer's behalf through the same reservation services and rules as the customer (`createForAdmin`, `quoteChangeForAdmin`/`changeForAdmin`, `cancelForAdmin`); only cancellation after the planned pick-up time is additionally allowed for an uncollected booking. Walk-in/phone customers without an online login are stored in `users` with `accountStatus = 'PENDING'` and `passwordHash = NULL` (`POST /api/admin/customers`), cannot sign in or obtain OAuth grants, and can have their driver profile edited by staff (`PATCH /api/customers/:userId`). Every such write is audited with the administrator as actor.
- Pick-up requires `documentsVerified: true` and passes all five `driver-readiness` checks (contact phone, age 18+, licence number, category B, validity through rental end) plus branch opening hours, vehicle availability and the 12-hour early pick-up window (`GET /api/reservations/admin/:id/pickup-readiness` exposes the authoritative server decision). Unpaid rent is shown as informative context and does not block pick-up.
- Customers may add their own hand-over report for pick-up and for return (`HandoverReportsService`, `GET`/`POST /api/reservations/:id/handover-reports`): an inspection checklist, odometer and fuel readings and condition notes. A report is evidence kept beside the staff record: it never completes the rental and never changes vehicle or fleet state. There is one immutable report per stage, an unticked checklist item requires notes, and the reporting window (`reservations/domain/handover-report-policy.ts`: from the hand-over until 24 hours after it) is decided by the server through `openStages`. Staff read the reports through `GET /api/reservations/admin/:id/handover-reports`.
- Map/location functionality remains an admin fleet concern unless a feature requirement says otherwise.
- Customer UI and admin UI must not bypass backend authorization once auth is present.

## Docker and local environment

- Pin important Docker image major versions rather than using floating `latest` tags.
- Keep secrets and environment-specific values in environment variables, not committed source files.
- Keep `.env.example` updated when required variables change.
- PostgreSQL should have a healthcheck in Compose.
- The normal local workflow runs PostgreSQL in Docker while NestJS and Vite run through pnpm.

## Definition of done for code changes

Before considering a change complete, as applicable:

1. Preserve module boundaries and existing behavior unless the requirement explicitly changes it.
2. Validate all new boundary inputs.
3. Add/update migrations for schema changes.
4. Add/update tests for meaningful business rules and regressions.
5. Regenerate the API contract (`pnpm api:client`) when a DTO, controller response or route changed, and commit the result.
6. Run formatting checks (`pnpm format:check`).
7. Run lint (`pnpm lint`).
8. Run TypeScript typecheck (`pnpm typecheck`).
9. Run relevant tests (`pnpm test`, plus `pnpm test:e2e` when persistence behavior changed).
10. Run build (`pnpm build`) when dependencies/environment allow it.
11. Ensure no `any`, debug code, secrets, dead files or accidental generated artifacts were introduced.
12. Keep `AGENTS.md` and `CLAUDE.md` identical whenever either is changed.

## Placement of NestJS modules

Keep every NestJS application module (including MCP, health, scheduled maintenance, and business features) under `src/modules/<feature>/`. This is an organizational rule, not a restriction on which modules may call other exported services. Keep `src/integrations/` for vendor-facing external adapters such as weather and optional future vendor adapters, `src/common/` for domain-independent infrastructure, `src/config/` for environment configuration, and `src/database/` for shared TypeORM setup, migrations, seeds, and database-wide tests. Root `app.module.ts` and `main.ts` remain composition/bootstrap entry points. Avoid parallel top-level feature-module directories. Do not move infrastructure into `modules/` simply because it uses NestJS decorators.
