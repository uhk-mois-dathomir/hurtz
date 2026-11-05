import { IsString, MaxLength, MinLength } from 'class-validator';

import { ReservationPeriodDto } from './reservation-period.dto';

export class CreateVehicleBlockDto extends ReservationPeriodDto {
  @IsString()
  @MinLength(1)
  @MaxLength(240)
  reason!: string;
}
