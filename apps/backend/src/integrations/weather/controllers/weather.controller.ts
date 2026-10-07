import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';

import { RateLimit } from '../../../common/rate-limit/rate-limit.decorator';

import { WeatherForecastResponseDto } from '../dto/weather-forecast-response.dto';
import { WeatherQueryDto } from '../dto/weather-query.dto';
import { WeatherService } from '../services/weather.service';

@ApiTags('weather')
@Controller('weather')
export class WeatherController {
  constructor(private readonly weatherService: WeatherService) {}

  @Get('forecast')
  @RateLimit({ limit: 60, windowMs: 60_000, scope: 'weather' })
  @ApiOkResponse({ type: WeatherForecastResponseDto })
  getForecast(
    @Query() query: WeatherQueryDto,
  ): Promise<WeatherForecastResponseDto> {
    return this.weatherService.getForecast(query.latitude, query.longitude);
  }
}
