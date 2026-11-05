import { ApiProperty } from '@nestjs/swagger';

import { VehicleHandoverDto } from './vehicle-handover.dto';

export class ReturnReservationDto extends VehicleHandoverDto {
  @ApiProperty({ example: 43120 })
  declare odometerKm: number;
}
