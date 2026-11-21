import { ApiProperty } from '@nestjs/swagger';

import { PublicVehicleResponseDto } from '../../vehicles/dto/public-vehicle-response.dto';
import type { ReservationQuote } from '../domain/reservation-quote';

export class ReservationQuoteResponseDto {
  vehicle!: PublicVehicleResponseDto;

  pickupBranchId!: string;

  returnBranchId!: string;

  pickupBranchName!: string;

  returnBranchName!: string;

  startAt!: Date;

  endAt!: Date;

  dailyRate!: number;

  rentalDays!: number;

  currency!: string;

  totalPrice!: number;

  @ApiProperty({
    description:
      'Submit this fingerprint with the reservation to accept the displayed vehicle and price.',
  })
  fingerprint!: string;

  static fromQuote(quote: ReservationQuote): ReservationQuoteResponseDto {
    return {
      vehicle: quote.vehicleSnapshot,
      pickupBranchId: quote.pickupBranchId,
      returnBranchId: quote.returnBranchId,
      pickupBranchName: quote.pickupBranchName,
      returnBranchName: quote.returnBranchName,

      startAt: quote.startAt,
      endAt: quote.endAt,
      dailyRate: quote.dailyRate,
      rentalDays: quote.rentalDays,
      currency: quote.currency,
      totalPrice: quote.totalPrice,
      fingerprint: quote.fingerprint,
    };
  }
}
