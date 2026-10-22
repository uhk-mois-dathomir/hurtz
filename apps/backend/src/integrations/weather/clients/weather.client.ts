import { BadGatewayException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';

import {
  WeatherForecastDayDto,
  WeatherForecastResponseDto,
} from '../dto/weather-forecast-response.dto';

const FORECAST_DAYS = 5;

const openMeteoResponseSchema = z.object({
  daily: z
    .object({
      time: z.array(z.iso.date()).min(1).max(FORECAST_DAYS),
      weather_code: z.array(z.number().int()),
      temperature_2m_min: z.array(z.number()),
      temperature_2m_max: z.array(z.number()),
      precipitation_probability_max: z.array(z.number().min(0).max(100).nullable()),
    })
    .refine(
      (daily) =>
        [
          daily.weather_code,
          daily.temperature_2m_min,
          daily.temperature_2m_max,
          daily.precipitation_probability_max,
        ].every((values) => values.length === daily.time.length),
      'Forecast arrays must have equal lengths',
    ),
});

@Injectable()
export class WeatherClient {
  constructor(private readonly config: ConfigService) {}

  async getForecast(latitude: number, longitude: number): Promise<WeatherForecastResponseDto> {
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
        signal: AbortSignal.timeout(this.config.getOrThrow<number>('WEATHER_TIMEOUT_MS')),
      });
    } catch {
      throw new ServiceUnavailableException({
        message: 'Weather provider is currently unavailable',
        code: 'WEATHER_PROVIDER_UNAVAILABLE',
      });
    }

    if (!response.ok) {
      throw new BadGatewayException({
        message: 'Weather provider returned an error',
        code: 'WEATHER_PROVIDER_ERROR',
      });
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch (error: unknown) {
      if (error instanceof SyntaxError) {
        throw new BadGatewayException({
          message: 'Weather provider returned invalid JSON',
          code: 'WEATHER_PROVIDER_INVALID_RESPONSE',
        });
      }
      throw new ServiceUnavailableException({
        message: 'Weather provider response could not be read',
        code: 'WEATHER_PROVIDER_UNREADABLE_RESPONSE',
      });
    }
    const parsed = openMeteoResponseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new BadGatewayException({
        message: 'Weather provider returned invalid data',
        code: 'WEATHER_PROVIDER_INVALID_RESPONSE',
      });
    }

    const { daily } = parsed.data;
    const days: WeatherForecastDayDto[] = [];

    for (const [index, date] of daily.time.entries()) {
      const weatherCode = daily.weather_code[index];
      const temperatureMin = daily.temperature_2m_min[index];
      const temperatureMax = daily.temperature_2m_max[index];
      const precipitationProbabilityMax = daily.precipitation_probability_max[index];

      if (
        weatherCode === undefined ||
        temperatureMin === undefined ||
        temperatureMax === undefined ||
        precipitationProbabilityMax === undefined
      ) {
        throw new BadGatewayException({
          message: 'Weather provider returned incomplete data',
          code: 'WEATHER_PROVIDER_INCOMPLETE_RESPONSE',
        });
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
