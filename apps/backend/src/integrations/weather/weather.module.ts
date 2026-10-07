import { Module } from '@nestjs/common';

import { WeatherClient } from './weather.client';
import { WeatherController } from './weather.controller';
import { WeatherService } from './weather.service';

@Module({
  controllers: [WeatherController],
  providers: [WeatherClient, WeatherService],
  exports: [WeatherService],
})
export class WeatherModule {}
