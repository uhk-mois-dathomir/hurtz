import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { WeatherClient } from '../clients/weather.client';
import { WeatherForecastResponseDto } from '../dto/weather-forecast-response.dto';

interface CachedForecast {
  readonly value: WeatherForecastResponseDto;
  readonly expiresAt: number;
}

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
      return cached.value;
    }

    const forecast = await this.weatherClient.getForecast(latitude, longitude);
    const ttlSeconds = this.config.getOrThrow<number>(
      'WEATHER_CACHE_TTL_SECONDS',
    );
    this.cache.set(key, {
      value: forecast,
      expiresAt: now + ttlSeconds * 1000,
    });
    this.cleanupExpired(now);

    return forecast;
  }

  private cleanupExpired(now: number): void {
    if (this.cache.size <= 100) {
      return;
    }

    for (const [key, entry] of this.cache) {
      if (entry.expiresAt <= now) {
        this.cache.delete(key);
      }
    }
  }
}
