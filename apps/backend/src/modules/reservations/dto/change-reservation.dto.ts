import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsInt, IsString, Matches, Min } from 'class-validator';

/** New rental window for an existing booking; the vehicle and branches never change. */
export class QuoteReservationChangeDto {
  @ApiProperty({ type: String, format: 'date-time' })
  @Type(() => Date)
  @IsDate()
  startAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  @Type(() => Date)
  @IsDate()
  endAt!: Date;
}

/** A change must confirm the exact terms the customer was shown. */
export class ChangeReservationDto extends QuoteReservationChangeDto {
  @ApiProperty({ description: 'Fingerprint received from POST /reservations/:id/change-quote.' })
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  quoteFingerprint!: string;

  @ApiProperty({ type: Number, minimum: 0, description: 'Quoted new total in minor units' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  quotedTotalPriceCents!: number;

  @ApiProperty({ example: 'CZK' })
  @IsString()
  @Matches(/^[A-Z]{3}$/)
  quotedCurrency!: string;
}
