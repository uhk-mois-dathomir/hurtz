import { ApiProperty } from '@nestjs/swagger';

export class WeatherForecastDayDto {
  @ApiProperty({ example: '2026-10-08' }) date!: string;
  @ApiProperty() weatherCode!: number;
  @ApiProperty() temperatureMin!: number;
  @ApiProperty() temperatureMax!: number;
  @ApiProperty({ nullable: true }) precipitationProbabilityMax!: number | null;
}

export class WeatherForecastResponseDto {
  @ApiProperty() source!: string;
  @ApiProperty({ type: WeatherForecastDayDto, isArray: true })
  days!: WeatherForecastDayDto[];
}
