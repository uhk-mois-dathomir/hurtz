import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

import { ConfirmReservationDto } from './confirm-reservation.dto';

/** Booking taken by the rental office for an existing customer account. */
export class AdminCreateReservationDto extends ConfirmReservationDto {
  @ApiProperty({ format: 'uuid', description: 'Customer account the booking belongs to.' })
  @IsUUID()
  customerUserId!: string;
}
