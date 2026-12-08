import { isIP } from 'node:net';
import { z } from 'zod';

import { parseAllowedOrigins } from '../common/security/origin-policy';
import { DEFAULT_BUSINESS_TIME_ZONE } from '../common/time/time-zone';

export const environmentSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(3000),
    CORS_ORIGIN: z
      .string()
      .refine((value) => {
        try {
          parseAllowedOrigins(value);
          return true;
        } catch {
          return false;
        }
      }, 'CORS_ORIGIN must be a list of exact HTTP(S) origins')
      .default('http://localhost:5173'),
    DB_HOST: z.string().min(1).default('localhost'),
    DB_PORT: z.coerce.number().int().positive().default(5432),
    DB_NAME: z.string().min(1).default('hurtz'),
    DB_USERNAME: z.string().min(1).default('hurtz'),
    DB_PASSWORD: z.string().min(1).default('hurtz-local-only-change-before-deploy'),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    DB_POOL_CONNECTION_TIMEOUT_MS: z.coerce.number().int().positive().max(60_000).default(10_000),
    DB_POOL_IDLE_TIMEOUT_MS: z.coerce.number().int().positive().max(600_000).default(30_000),
    DB_LOCK_TIMEOUT_MS: z.coerce.number().int().positive().max(60_000).default(3000),
    DB_STATEMENT_TIMEOUT_MS: z.coerce.number().int().positive().max(600_000).default(15_000),
    DB_SLOW_QUERY_MS: z.coerce.number().int().positive().max(600_000).default(1000),
    TRUST_PROXY_ADDRESSES: z
      .string()
      .refine(
        (value) =>
          value.split(',').every((entry) => {
            const [address, prefix, extra] = entry.trim().split('/');
            if (address === undefined || extra !== undefined) return false;
            const version = isIP(address);
            return (
              version !== 0 &&
              (prefix === undefined ||
                (/^\d+$/.test(prefix) && Number(prefix) <= (version === 4 ? 32 : 128)))
            );
          }),
        'Use comma-separated proxy IP addresses or CIDR ranges',
      )
      .optional(),
    AUTH_SESSION_TTL_SECONDS: z.coerce.number().int().positive().max(2_592_000).default(604_800),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    AUTH_COOKIE_SECURE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    TRUST_PROXY: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    BUSINESS_TIME_ZONE: z
      .string()
      .min(1)
      .refine((timeZone) => {
        try {
          new Intl.DateTimeFormat('en-US', { timeZone });
          return true;
        } catch {
          return false;
        }
      }, 'BUSINESS_TIME_ZONE must be a valid IANA time zone')
      .default(DEFAULT_BUSINESS_TIME_ZONE),
    WEATHER_API_BASE_URL: z.url().default('https://api.open-meteo.com/v1/forecast'),
    WEATHER_TIMEOUT_MS: z.coerce.number().int().positive().max(30000).default(5000),
    WEATHER_STALE_TTL_SECONDS: z.coerce.number().int().positive().max(86400).default(3600),
    WEATHER_CACHE_TTL_SECONDS: z.coerce.number().int().positive().max(3600).default(600),
    MCP_PUBLIC_URL: z.url().optional(),
    MCP_OAUTH_ISSUER: z.url().optional(),
    DATA_RETENTION_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    // Only Stripe test-mode keys are accepted, so this deployment can never charge a real card.
    STRIPE_SECRET_KEY: z
      .string()
      .regex(/^(sk|rk)_test_[A-Za-z0-9]+$/, 'STRIPE_SECRET_KEY must be a Stripe test-mode key')
      .optional(),
    STRIPE_WEBHOOK_SECRET: z
      .string()
      .regex(/^whsec_[A-Za-z0-9+/=_-]+$/, 'STRIPE_WEBHOOK_SECRET must be a Stripe signing secret')
      .optional(),
    STRIPE_API_BASE_URL: z.url().default('https://api.stripe.com'),
    STRIPE_TIMEOUT_MS: z.coerce.number().int().positive().max(30000).default(10000),
  })
  .superRefine((environment, ctx) => {
    if (environment.DB_LOCK_TIMEOUT_MS >= environment.DB_STATEMENT_TIMEOUT_MS) {
      ctx.addIssue({
        code: 'custom',
        path: ['DB_LOCK_TIMEOUT_MS'],
        message: 'Lock timeout must be shorter than statement timeout',
      });
    }
    if (
      (environment.MCP_PUBLIC_URL === undefined) !==
      (environment.MCP_OAUTH_ISSUER === undefined)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['MCP_PUBLIC_URL'],
        message: 'Configure both MCP_PUBLIC_URL and MCP_OAUTH_ISSUER together',
      });
    }
    if (
      environment.STRIPE_WEBHOOK_SECRET !== undefined &&
      environment.STRIPE_SECRET_KEY === undefined
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['STRIPE_WEBHOOK_SECRET'],
        message: 'A Stripe webhook secret requires STRIPE_SECRET_KEY',
      });
    }
    if (environment.MCP_PUBLIC_URL !== undefined && environment.MCP_OAUTH_ISSUER !== undefined) {
      const resource = new URL(environment.MCP_PUBLIC_URL);
      const issuer = new URL(environment.MCP_OAUTH_ISSUER);
      if (
        resource.origin !== issuer.origin ||
        issuer.pathname !== '/' ||
        issuer.search ||
        issuer.hash
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['MCP_OAUTH_ISSUER'],
          message: 'OAuth issuer must match public MCP origin (without path)',
        });
      }
      if (environment.NODE_ENV === 'production' && resource.protocol !== 'https:') {
        ctx.addIssue({
          code: 'custom',
          path: ['MCP_PUBLIC_URL'],
          message: 'Production OAuth requires public HTTPS',
        });
      }
    }
    if (environment.NODE_ENV !== 'production') return;
    if (!environment.AUTH_COOKIE_SECURE) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_COOKIE_SECURE'],
        message: 'Production requires secure session cookies',
      });
    }
    if (
      environment.DB_PASSWORD.length < 12 ||
      ['hurtz', 'hurtz-local-only-change-before-deploy'].includes(environment.DB_PASSWORD)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['DB_PASSWORD'],
        message: 'Production requires a unique password of at least 12 characters',
      });
    }
  });

export type Environment = z.infer<typeof environmentSchema>;
