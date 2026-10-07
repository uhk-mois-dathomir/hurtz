import { z } from 'zod';

export const environmentSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  DB_HOST: z.string().min(1).default('localhost'),
  DB_PORT: z.coerce.number().int().positive().default(5432),
  DB_NAME: z.string().min(1).default('hurtz'),
  DB_USERNAME: z.string().min(1).default('hurtz'),
  DB_PASSWORD: z.string().min(1).default('hurtz'),
  WEATHER_API_BASE_URL: z
    .url()
    .default('https://api.open-meteo.com/v1/forecast'),
});

export type Environment = z.infer<typeof environmentSchema>;
