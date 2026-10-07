import {
  BadGatewayException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';

import {
  WeatherForecastDayDto,
  WeatherForecastResponseDto,
} from '../dto/weather-forecast-response.dto';

const WEATHER_TIMEOUT_MS = 5000;
const FORECAST_DAYS = 5;

const openMeteoResponseSchema = z.object({
  daily: z.object({
    time: z.array(z.string()),
    weather_code: z.array(z.number()),
    temperature_2m_min: z.array(z.number()),
    temperature_2m_max: z.array(z.number()),
    precipitation_probability_max: z.array(z.number().nullable()),
  }),
});

@Injectable()
export class WeatherClient {
  constructor(private readonly config: ConfigService) {}

  async getForecast(
    latitude: number,
    longitude: number,
  ): Promise<WeatherForecastResponseDto> {
    const baseUrl = this.config.getOrThrow<string>('WEATHER_API_BASE_URL');
    const url = new URL(baseUrl);
    url.searchParams.set('latitude', String(latitude));
    url.searchParams.set('longitude', String(longitude));
    url.searchParams.set(
      'daily',
      [
        'weather_code',
        'temperature_2m_min',
        'temperature_2m_max',
        'precipitation_probability_max',
      ].join(','),
    );
    url.searchParams.set('timezone', 'auto');
    url.searchParams.set('forecast_days', String(FORECAST_DAYS));

    let response: Response;
    try {
      response = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(WEATHER_TIMEOUT_MS),
      });
    } catch {
      throw new ServiceUnavailableException(
        'Weather provider is currently unavailable',
      );
    }

    if (!response.ok) {
      throw new BadGatewayException('Weather provider returned an error');
    }

    const payload: unknown = await response.json();
    const parsed = openMeteoResponseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new BadGatewayException('Weather provider returned invalid data');
    }

    const { daily } = parsed.data;
    const days: WeatherForecastDayDto[] = [];

    for (const [index, date] of daily.time.entries()) {
      const weatherCode = daily.weather_code[index];
      const temperatureMin = daily.temperature_2m_min[index];
      const temperatureMax = daily.temperature_2m_max[index];
      const precipitationProbabilityMax =
        daily.precipitation_probability_max[index];

      if (
        weatherCode === undefined ||
        temperatureMin === undefined ||
        temperatureMax === undefined ||
        precipitationProbabilityMax === undefined
      ) {
        throw new BadGatewayException('Weather provider returned incomplete data');
      }

      days.push({
        date,
        weatherCode,
        temperatureMin,
        temperatureMax,
        precipitationProbabilityMax,
      });
    }

    return { source: 'Open-Meteo', days };
  }
}
