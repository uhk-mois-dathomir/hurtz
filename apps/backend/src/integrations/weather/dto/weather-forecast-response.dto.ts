import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class WeatherForecastDayDto {
  @ApiProperty({ example: '2026-10-08' }) date!: string;
  @ApiProperty() weatherCode!: number;
  @ApiProperty() temperatureMin!: number;
  @ApiProperty() temperatureMax!: number;
  @ApiProperty({ type: Number, nullable: true }) precipitationProbabilityMax!: number | null;
}

export class WeatherForecastResponseDto {
  @ApiProperty() source!: string;
  @ApiPropertyOptional({ description: 'True when serving cached data during a provider outage' })
  isStale?: boolean;
  @ApiPropertyOptional({
    format: 'date-time',
    description: 'When the provider response was fetched',
  })
  fetchedAt?: string;
  @ApiProperty({ type: WeatherForecastDayDto, isArray: true })
  days!: WeatherForecastDayDto[];
}
