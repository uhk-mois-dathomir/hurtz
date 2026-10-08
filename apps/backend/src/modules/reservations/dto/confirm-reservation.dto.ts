import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';

import { CreateReservationDto } from './create-reservation.dto';

/** A booking must confirm the exact server-issued quote shown to the customer. */
export class ConfirmReservationDto extends CreateReservationDto {
  @ApiProperty({ description: 'Fingerprint received from POST /reservations/quote.' })
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  quoteFingerprint!: string;
}
