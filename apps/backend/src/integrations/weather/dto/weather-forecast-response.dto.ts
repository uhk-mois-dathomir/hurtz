import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class WeatherForecastDayDto {
  @ApiProperty({ example: '2026-10-08' }) date!: string;
  weatherCode!: number;
  temperatureMin!: number;
  temperatureMax!: number;
  precipitationProbabilityMax!: number | null;
}

export class WeatherForecastResponseDto {
  source!: string;
  @ApiPropertyOptional({ description: 'True when serving cached data during a provider outage' })
  isStale?: boolean;
  @ApiPropertyOptional({
    format: 'date-time',
    description: 'When the provider response was fetched',
  })
  fetchedAt?: string;
  days!: WeatherForecastDayDto[];
}
