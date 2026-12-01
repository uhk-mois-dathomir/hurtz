import { ApiProperty } from '@nestjs/swagger';
import { Equals } from 'class-validator';

import { VehicleHandoverDto } from './vehicle-handover.dto';

export class PickupReservationDto extends VehicleHandoverDto {
  @ApiProperty({ example: 42500 })
  declare odometerKm: number;

  /** The profile only says a licence exists; staff must see the physical document. */
  @ApiProperty({
    enum: [true],
    description: 'Staff confirm they checked the physical driving licence and identity document.',
  })
  @Equals(true, { message: 'Confirm that the driving licence was checked in person.' })
  documentsVerified!: true;
}
