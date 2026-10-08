import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { WeatherClient } from '../clients/weather.client';
import { WeatherForecastResponseDto } from '../dto/weather-forecast-response.dto';

interface CachedForecast {
  readonly value: WeatherForecastResponseDto;
  readonly expiresAt: number;
}

const MAX_CACHED_FORECASTS = 100;

@Injectable()
export class WeatherService {
  private readonly cache = new Map<string, CachedForecast>();

  constructor(
    private readonly weatherClient: WeatherClient,
    private readonly config: ConfigService,
  ) {}

  async getForecast(
    latitude: number,
    longitude: number,
  ): Promise<WeatherForecastResponseDto> {
    const key = `${latitude.toFixed(4)}:${longitude.toFixed(4)}`;
    const now = Date.now();
    const cached = this.cache.get(key);

    if (cached !== undefined && cached.expiresAt > now) {
      // Refresh insertion order so the oldest entry can be evicted first.
      this.cache.delete(key);
      this.cache.set(key, cached);
      return cached.value;
    }

    const forecast = await this.weatherClient.getForecast(latitude, longitude);
    const ttlSeconds = this.config.getOrThrow<number>(
      'WEATHER_CACHE_TTL_SECONDS',
    );
    this.cache.delete(key);
    this.cache.set(key, {
      value: forecast,
      expiresAt: now + ttlSeconds * 1000,
    });
    this.cleanupExpired(now);

    return forecast;
  }

  private cleanupExpired(now: number): void {
    for (const [key, entry] of this.cache) {
      if (entry.expiresAt <= now) {
        this.cache.delete(key);
      }
    }
    while (this.cache.size > MAX_CACHED_FORECASTS) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey === undefined) break;
      this.cache.delete(oldestKey);
    }
  }
}
