import { Module } from '@nestjs/common';

import { WeatherClient } from './clients/weather.client';
import { WeatherController } from './controllers/weather.controller';
import { WeatherService } from './services/weather.service';

@Module({
  controllers: [WeatherController],
  providers: [WeatherClient, WeatherService],
  exports: [WeatherService],
})
export class WeatherModule {}
