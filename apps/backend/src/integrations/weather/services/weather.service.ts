import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LRUCache } from 'lru-cache';

import { WeatherClient } from '../clients/weather.client';
import { WeatherForecastResponseDto } from '../dto/weather-forecast-response.dto';

interface CachedForecast {
  readonly value: WeatherForecastResponseDto;
  readonly expiresAt: number;
}

const MAX_CACHED_FORECASTS = 100;
const PROVIDER_RETRY_DELAY_MS = 30_000;

interface ForecastCoordinates {
  readonly latitude: number;
  readonly longitude: number;
}

function isProviderFailure(error: unknown): boolean {
  return error instanceof BadGatewayException || error instanceof ServiceUnavailableException;
}

@Injectable()
export class WeatherService {
  private readonly logger = new Logger(WeatherService.name);
  private readonly cache = new LRUCache<string, CachedForecast, ForecastCoordinates>({
    max: MAX_CACHED_FORECASTS,
    // max bounds memory; TTL checks reject expired data without deleting an active refresh.
    noDeleteOnFetchRejection: true,
    // Eviction must not fail a caller already waiting for the provider.
    ignoreFetchAbort: true,
    ttlResolution: 0,
    perf: { now: () => Date.now() },
    fetchMethod: async (_key, _cached, { context, options }) => {
      if (this.retryAt > Date.now()) throw this.unavailable();
      const forecast = await this.refreshForecast(context.latitude, context.longitude);
      options.ttl = this.freshTtlMs + this.staleTtlMs;
      return forecast;
    },
  });
  private retryAt = 0;

  constructor(
    private readonly weatherClient: WeatherClient,
    private readonly config: ConfigService,
  ) {}

  private get freshTtlMs(): number {
    return this.config.getOrThrow<number>('WEATHER_CACHE_TTL_SECONDS') * 1000;
  }

  private get staleTtlMs(): number {
    return this.config.getOrThrow<number>('WEATHER_STALE_TTL_SECONDS') * 1000;
  }

  async getForecast(latitude: number, longitude: number): Promise<WeatherForecastResponseDto> {
    const key = `${latitude.toFixed(4)}:${longitude.toFixed(4)}`;
    const now = Date.now();
    const cached = this.cache.peek(key);
    if (cached !== undefined && cached.expiresAt > now) {
      // Serving a fresh forecast updates its recency.
      this.cache.get(key);
      return cached.value;
    }
    // A rejected fetch still inserts a placeholder and can evict useful fallbacks.
    // Existing entries include in-flight fetches, which callers must keep sharing.
    if (this.retryAt > now && this.cache.getRemainingTTL(key) === 0) {
      throw this.unavailable();
    }
    try {
      const refreshed = await this.cache.fetch(key, {
        forceRefresh: true,
        context: { latitude, longitude },
      });
      if (refreshed === undefined) throw this.unavailable();
      return refreshed.value;
    } catch (error: unknown) {
      if (!isProviderFailure(error)) throw error;
      return this.getFallback(key);
    }
  }

  private async refreshForecast(latitude: number, longitude: number): Promise<CachedForecast> {
    let forecast: WeatherForecastResponseDto;
    try {
      forecast = await this.weatherClient.getForecast(latitude, longitude);
    } catch (error: unknown) {
      if (!isProviderFailure(error)) throw error;
      this.retryAt = Date.now() + PROVIDER_RETRY_DELAY_MS;
      this.logger.warn('Weather provider unavailable; using cached data when possible');
      throw error;
    }
    this.retryAt = 0;
    const fetchedAt = Date.now();
    const value = { ...forecast, isStale: false, fetchedAt: new Date(fetchedAt).toISOString() };
    return { value, expiresAt: fetchedAt + this.freshTtlMs };
  }

  private getFallback(key: string): WeatherForecastResponseDto {
    const cached = this.cache.peek(key);
    if (cached !== undefined && this.cache.getRemainingTTL(key) > 0) {
      return { ...cached.value, isStale: true };
    }
    throw this.unavailable();
  }

  private unavailable(): ServiceUnavailableException {
    return new ServiceUnavailableException({
      message: 'Weather forecast is temporarily unavailable',
      code: 'WEATHER_FORECAST_UNAVAILABLE',
    });
  }
}
