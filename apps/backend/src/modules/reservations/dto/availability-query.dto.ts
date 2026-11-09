import { Type } from 'class-transformer';
import { IsDate } from 'class-validator';

import { SearchVehiclesQueryDto } from '../../vehicles/dto/search-vehicles-query.dto';

export class AvailabilityQueryDto extends SearchVehiclesQueryDto {
  @Type(() => Date)
  @IsDate()
  startAt!: Date;

  @Type(() => Date)
  @IsDate()
  endAt!: Date;
}
