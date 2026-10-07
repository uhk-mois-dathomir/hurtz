import { z } from 'zod';

export const environmentSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  DB_HOST: z.string().min(1).default('localhost'),
  DB_PORT: z.coerce.number().int().positive().default(5432),
  DB_NAME: z.string().min(1).default('hurtz'),
  DB_USERNAME: z.string().min(1).default('hurtz'),
  DB_PASSWORD: z.string().min(1).default('hurtz'),
  AUTH_SESSION_TTL_SECONDS: z.coerce
    .number()
    .int()
    .positive()
    .max(2_592_000)
    .default(604_800),
  AUTH_COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  SEED_ADMIN_EMAIL: z.email().optional(),
  SEED_ADMIN_PASSWORD: z.string().min(10).max(128).optional(),
  SEED_ADMIN_FULL_NAME: z.string().min(2).max(120).default('Hurtz Admin'),
  WEATHER_API_BASE_URL: z
    .url()
    .default('https://api.open-meteo.com/v1/forecast'),
});

export type Environment = z.infer<typeof environmentSchema>;
