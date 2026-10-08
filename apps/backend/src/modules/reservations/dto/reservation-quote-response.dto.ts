import { ApiProperty } from '@nestjs/swagger';

import { PublicVehicleResponseDto } from '../../vehicles/dto/public-vehicle-response.dto';
import type { ReservationQuote } from '../services/reservations.service';

export class ReservationQuoteResponseDto {
  @ApiProperty({ type: PublicVehicleResponseDto })
  vehicle!: PublicVehicleResponseDto;

  @ApiProperty({ type: String, format: 'date-time' })
  startAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  endAt!: Date;

  @ApiProperty()
  dailyRate!: number;

  @ApiProperty()
  rentalDays!: number;

  @ApiProperty()
  currency!: string;

  @ApiProperty()
  totalPrice!: number;

  static fromQuote(quote: ReservationQuote): ReservationQuoteResponseDto {
    return {
      vehicle: quote.vehicleSnapshot,
      startAt: quote.startAt,
      endAt: quote.endAt,
      dailyRate: quote.dailyRate,
      rentalDays: quote.rentalDays,
      currency: quote.currency,
      totalPrice: quote.totalPrice,
    };
  }
}
