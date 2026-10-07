import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsLatitude, IsLongitude, IsNumber } from 'class-validator';

export class WeatherQueryDto {
  @ApiProperty({ example: 50.2104 })
  @Type(() => Number)
  @IsNumber()
  @IsLatitude()
  latitude!: number;

  @ApiProperty({ example: 15.8252 })
  @Type(() => Number)
  @IsNumber()
  @IsLongitude()
  longitude!: number;
}
