import { defineConfig } from 'orval';

/**
 * Generates Zod schemas from the backend's published OpenAPI contract. They are
 * the single source of truth for REST response validation on the frontend, so a
 * changed DTO surfaces as a failing typecheck instead of a runtime parse error.
 */
export default defineConfig({
  hurtz: {
    input: { target: '../../openapi.json' },
    output: {
      mode: 'single',
      target: 'src/shared/api/generated/hurtz.zod.ts',
      client: 'zod',
      indexFiles: false,
      override: { zod: { generate: { param: false, query: false, header: false } } },
    },
  },
});
