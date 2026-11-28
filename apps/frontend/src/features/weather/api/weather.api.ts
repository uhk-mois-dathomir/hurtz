import type { z } from 'zod';

import { WeatherControllerGetForecastResponse } from '../../../shared/api/generated/hurtz.zod';
import { apiFetch } from '../../../shared/api/http';

const weatherForecastSchema = WeatherControllerGetForecastResponse;

export type WeatherForecast = z.infer<typeof weatherForecastSchema>;

export function getWeatherForecast(latitude: number, longitude: number): Promise<WeatherForecast> {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
  });

  return apiFetch(`/api/weather/forecast?${params.toString()}`, weatherForecastSchema);
}
