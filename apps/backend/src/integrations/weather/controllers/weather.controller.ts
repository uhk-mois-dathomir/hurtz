import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';

import { WeatherForecastResponseDto } from '../dto/weather-forecast-response.dto';
import { WeatherQueryDto } from '../dto/weather-query.dto';
import { WeatherService } from '../services/weather.service';

@ApiTags('weather')
@Controller('weather')
export class WeatherController {
  constructor(private readonly weatherService: WeatherService) {}

  @Get('forecast')
  @ApiOkResponse({ type: WeatherForecastResponseDto })
  @ApiServiceUnavailableResponse({
    description: 'Weather provider unavailable and no usable cached forecast',
  })
  getForecast(@Query() query: WeatherQueryDto): Promise<WeatherForecastResponseDto> {
    return this.weatherService.getForecast(query.latitude, query.longitude);
  }
}
