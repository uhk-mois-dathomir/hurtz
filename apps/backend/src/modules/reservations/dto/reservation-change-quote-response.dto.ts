import { ApiProperty } from '@nestjs/swagger';

import { ReservationQuoteResponseDto } from './reservation-quote-response.dto';
import type { ReservationChangeQuote } from '../services/reservation-change.service';

/** The quote for moving an existing rental, alongside the terms it replaces. */
export class ReservationChangeQuoteResponseDto extends ReservationQuoteResponseDto {
  @ApiProperty({ format: 'uuid' })
  reservationId!: string;

  previousStartAt!: Date;

  previousEndAt!: Date;

  previousTotalPrice!: number;

  @ApiProperty({ description: 'New total minus the previous one; negative means cheaper' })
  priceDifference!: number;

  @ApiProperty({
    description: 'New total in minor currency units; replay it unchanged when confirming',
  })
  totalPriceCents!: number;

  static fromChangeQuote(
    this: void,
    quote: ReservationChangeQuote,
  ): ReservationChangeQuoteResponseDto {
    return {
      ...ReservationQuoteResponseDto.fromQuote(quote),
      reservationId: quote.reservationId,
      previousStartAt: quote.previousStartAt,
      previousEndAt: quote.previousEndAt,
      previousTotalPrice: quote.previousTotalPrice,
      priceDifference: quote.priceDifference,
      totalPriceCents: quote.totalPriceCents,
    };
  }
}
