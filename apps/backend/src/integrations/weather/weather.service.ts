import { Injectable } from '@nestjs/common';

import { WeatherForecastResponseDto } from './dto/weather-forecast-response.dto';
import { WeatherClient } from './weather.client';

@Injectable()
export class WeatherService {
  constructor(private readonly weatherClient: WeatherClient) {}

  getForecast(
    latitude: number,
    longitude: number,
  ): Promise<WeatherForecastResponseDto> {
    return this.weatherClient.getForecast(latitude, longitude);
  }
}
