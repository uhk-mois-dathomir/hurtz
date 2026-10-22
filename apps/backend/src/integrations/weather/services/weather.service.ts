import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { WeatherClient } from '../clients/weather.client';
import { WeatherForecastResponseDto } from '../dto/weather-forecast-response.dto';

interface CachedForecast {
  readonly value: WeatherForecastResponseDto;
  readonly expiresAt: number;
  readonly staleUntil: number;
}

const MAX_CACHED_FORECASTS = 100;
const PROVIDER_RETRY_DELAY_MS = 30_000;

@Injectable()
export class WeatherService {
  private readonly logger = new Logger(WeatherService.name);
  private readonly cache = new Map<string, CachedForecast>();
  private readonly inFlight = new Map<string, Promise<WeatherForecastResponseDto>>();
  private retryAt = 0;

  constructor(
    private readonly weatherClient: WeatherClient,
    private readonly config: ConfigService,
  ) {}

  async getForecast(latitude: number, longitude: number): Promise<WeatherForecastResponseDto> {
    const key = `${latitude.toFixed(4)}:${longitude.toFixed(4)}`;
    const now = Date.now();
    this.cleanupExpired(now);
    const cached = this.cache.get(key);
    if (cached !== undefined && cached.expiresAt > now) {
      this.cache.delete(key);
      this.cache.set(key, cached);
      return cached.value;
    }
    const pending = this.inFlight.get(key);
    if (pending !== undefined) return pending;
    if (this.retryAt > now) return this.getFallback(key);

    const request = this.refreshForecast(key, latitude, longitude);
    this.inFlight.set(key, request);
    try {
      return await request;
    } finally {
      this.inFlight.delete(key);
    }
  }

  private async refreshForecast(
    key: string,
    latitude: number,
    longitude: number,
  ): Promise<WeatherForecastResponseDto> {
    let forecast: WeatherForecastResponseDto;
    try {
      forecast = await this.weatherClient.getForecast(latitude, longitude);
    } catch (error: unknown) {
      if (!(error instanceof BadGatewayException || error instanceof ServiceUnavailableException))
        throw error;
      this.retryAt = Date.now() + PROVIDER_RETRY_DELAY_MS;
      this.logger.warn('Weather provider unavailable; using cached data when possible');
      return this.getFallback(key);
    }
    this.retryAt = 0;
    const fetchedAt = Date.now();
    const expiresAt =
      fetchedAt + this.config.getOrThrow<number>('WEATHER_CACHE_TTL_SECONDS') * 1000;
    const value = { ...forecast, isStale: false, fetchedAt: new Date(fetchedAt).toISOString() };
    this.cache.delete(key);
    this.cache.set(key, {
      value,
      expiresAt,
      staleUntil: expiresAt + this.config.getOrThrow<number>('WEATHER_STALE_TTL_SECONDS') * 1000,
    });
    this.cleanupExpired(fetchedAt);
    return value;
  }

  private getFallback(key: string): WeatherForecastResponseDto {
    const cached = this.cache.get(key);
    if (cached !== undefined && cached.staleUntil > Date.now()) {
      return { ...cached.value, isStale: true };
    }
    throw new ServiceUnavailableException({
      message: 'Weather forecast is temporarily unavailable',
      code: 'WEATHER_FORECAST_UNAVAILABLE',
    });
  }

  private cleanupExpired(now: number): void {
    for (const [key, entry] of this.cache) {
      if (entry.staleUntil <= now) this.cache.delete(key);
    }
    while (this.cache.size > MAX_CACHED_FORECASTS) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey === undefined) break;
      this.cache.delete(oldestKey);
    }
  }
}
