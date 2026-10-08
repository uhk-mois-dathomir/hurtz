import { z } from 'zod';

import { parseAllowedOrigins } from '../common/security/origin-policy';

export const environmentSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  CORS_ORIGIN: z.string().refine((value) => {
    try {
      parseAllowedOrigins(value);
      return true;
    } catch {
      return false;
    }
  }, 'CORS_ORIGIN must be a list of exact HTTP(S) origins').default('http://localhost:5173'),
  DB_HOST: z.string().min(1).default('localhost'),
  DB_PORT: z.coerce.number().int().positive().default(5432),
  DB_NAME: z.string().min(1).default('hurtz'),
  DB_USERNAME: z.string().min(1).default('hurtz'),
  DB_PASSWORD: z.string().min(1).default('hurtz-local-only-change-before-deploy'),
  AUTH_SESSION_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .max(2_592_000)
    .default(604_800),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  AUTH_COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  SEED_ADMIN_EMAIL: z.email().optional(),
  SEED_ADMIN_PASSWORD: z.string().min(10).max(128).optional(),
  SEED_ADMIN_FULL_NAME: z.string().min(2).max(120).default('Hurtz Admin'),
  BUSINESS_TIME_ZONE: z.string().min(1).refine((timeZone) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone });
      return true;
    } catch {
      return false;
    }
  }, 'BUSINESS_TIME_ZONE must be a valid IANA time zone').default('Europe/Prague'),
  WEATHER_API_BASE_URL: z
    .url()
    .default('https://api.open-meteo.com/v1/forecast'),
  WEATHER_CACHE_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .max(3600)
    .default(600),
  OPENAI_API_KEY: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().min(1).optional(),
  ),
  OPENAI_MODEL: z.string().min(1).default('gpt-4.1-mini'),
  OPENAI_RESPONSES_URL: z
    .url()
    .default('https://api.openai.com/v1/responses'),
  LLM_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .positive()
    .max(120_000)
    .default(30_000),
  DATA_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  ASSISTANT_MAX_TOOL_ROUNDS: z.coerce
    .number()
    .int()
    .positive()
    .max(10)
    .default(5),
}).superRefine((environment, ctx) => {
  if (environment.NODE_ENV !== 'production') return;
  if (!environment.AUTH_COOKIE_SECURE) {
    ctx.addIssue({ code: 'custom', path: ['AUTH_COOKIE_SECURE'], message: 'Production requires secure session cookies' });
  }
  if (
    environment.DB_PASSWORD.length < 12 ||
    ['hurtz', 'hurtz-local-only-change-before-deploy'].includes(environment.DB_PASSWORD)
  ) {
    ctx.addIssue({ code: 'custom', path: ['DB_PASSWORD'], message: 'Production requires a unique password of at least 12 characters' });
  }
  if (environment.SEED_ADMIN_PASSWORD === 'change-this-local-password') {
    ctx.addIssue({ code: 'custom', path: ['SEED_ADMIN_PASSWORD'], message: 'Production cannot use the example admin password' });
  }
});

export type Environment = z.infer<typeof environmentSchema>;
