import { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';

const weatherDaySchema = z.object({
  date: z.string(),
  weatherCode: z.number().int(),
  temperatureMin: z.number(),
  temperatureMax: z.number(),
  precipitationProbabilityMax: z.number().nullable(),
});

const weatherForecastSchema = z.object({
  source: z.string(),
  isStale: z.boolean().default(false),
  fetchedAt: z.iso.datetime().optional(),
  days: z.array(weatherDaySchema),
});

export type WeatherForecast = z.infer<typeof weatherForecastSchema>;

export function getWeatherForecast(latitude: number, longitude: number): Promise<WeatherForecast> {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
  });

  return apiFetch(`/api/weather/forecast?${params.toString()}`, weatherForecastSchema);
}
