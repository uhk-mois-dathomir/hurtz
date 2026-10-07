import { Injectable } from '@nestjs/common';

import { WeatherClient } from '../clients/weather.client';
import { WeatherForecastResponseDto } from '../dto/weather-forecast-response.dto';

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
