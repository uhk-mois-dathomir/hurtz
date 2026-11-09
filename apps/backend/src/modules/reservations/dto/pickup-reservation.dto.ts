import { ApiProperty } from '@nestjs/swagger';

import { VehicleHandoverDto } from './vehicle-handover.dto';

export class PickupReservationDto extends VehicleHandoverDto {
  @ApiProperty({ example: 42500 })
  declare odometerKm: number;
}
