import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsNumber, IsOptional, Max, Min } from 'class-validator';

import { MAX_MONEY_AMOUNT } from '../../../common/validation/money';
import { SearchVehiclesQueryDto } from '../../vehicles/dto/search-vehicles-query.dto';

export class AvailabilityQueryDto extends SearchVehiclesQueryDto {
  @Type(() => Date)
  @IsDate()
  startAt!: Date;

  @Type(() => Date)
  @IsDate()
  endAt!: Date;

  @ApiPropertyOptional({ description: 'Upper limit for the total rental price of the interval.' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_MONEY_AMOUNT)
  maxTotalPrice?: number;
}
