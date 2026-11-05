import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsString, Matches, Min } from 'class-validator';

import { ReservationPeriodDto } from './reservation-period.dto';

// The vehicle and branches remain fixed when quoting new dates for an existing booking.
export class QuoteReservationChangeDto extends ReservationPeriodDto {}

/** A change must confirm the exact terms the customer was shown. */
export class ChangeReservationDto extends QuoteReservationChangeDto {
  @ApiProperty({ description: 'Fingerprint received from POST /reservations/:id/change-quote.' })
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  quoteFingerprint!: string;

  @ApiProperty({ description: 'Quoted new total in minor units' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  quotedTotalPriceCents!: number;

  @ApiProperty({ example: 'CZK' })
  @IsString()
  @Matches(/^[A-Z]{3}$/)
  quotedCurrency!: string;
}
