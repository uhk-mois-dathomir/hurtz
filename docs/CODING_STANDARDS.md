# Coding standards

## General

- Names carry intent. Functions are verbs; booleans start with `is`, `has` or `can`.
- Keep functions small and single-purpose. Prefer early returns over deep nesting.
- No magic numbers or strings; use named constants/enums.
- Comments explain *why*, not *what*.
- Do not abstract after only two similar occurrences. Prefer duplication over the wrong abstraction.
- Prettier owns formatting; ESLint/typecheck run in CI and pre-commit.

## TypeScript

- `strict: true`, `noUncheckedIndexedAccess: true`.
- No `any`. Use `unknown` and narrow it.
- Validate HTTP, MCP and external-API input at runtime.
- Prefer type guards / `satisfies` over assertions.
- Prefer discriminated unions for stateful results.
- Prefer `const` and readonly data.
- Run independent async operations concurrently; never leave promises floating.

## PostgreSQL

- Index foreign keys and columns used by important `WHERE`, `JOIN` and `ORDER BY` clauses.
- Measure with `EXPLAIN (ANALYZE, BUFFERS)` before optimizing.
- Never use `SELECT *` in application queries.
- Avoid ORM N+1 queries; join or batch.
- Keep predicates sargable.
- Prefer keyset pagination for large result sets.
- Batch writes; use `ON CONFLICT` for upserts.
- Prefer `EXISTS` over `COUNT(*) > 0`.
- Keep transactions short; never perform external HTTP calls inside them.
- Put integrity in the database too: `NOT NULL`, `FOREIGN KEY`, `CHECK`, `UNIQUE` where applicable.
- Use migrations; never enable TypeORM `synchronize` outside disposable experiments.

## React

- Keep state close to where it is used.
- Derive values during render instead of duplicating them in state.
- `useEffect` is for synchronization with external systems, not data fetching or derived state.
- Use TanStack Query for server state.
- Use React Hook Form + Zod for forms.
- Keep feature components focused; extract reusable logic only when it has a clear responsibility.
- Memoize only after profiling.
- Use stable IDs as list keys.

## NestJS

- Organize by feature, not by technical file type.
- Controllers stay thin; services own business logic; repositories own queries.
- Validate DTOs globally with whitelist + forbid-non-whitelisted + transform.
- Never return TypeORM entities directly from controllers.
- Read environment through validated `@nestjs/config` configuration.
- Use domain errors / HTTP exceptions and a global problem-details filter.
- Avoid cyclic module dependencies and `forwardRef`.
- MCP tools use exported services, never repositories.
