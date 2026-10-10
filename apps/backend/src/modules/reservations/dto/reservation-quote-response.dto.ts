import { ApiProperty } from '@nestjs/swagger';

import { PublicVehicleResponseDto } from '../../vehicles/dto/public-vehicle-response.dto';
import type { ReservationQuote } from '../domain/reservation-quote';

export class ReservationQuoteResponseDto {
  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Total included kilometres; null means unlimited',
  })
  includedKmSnapshot!: number | null;
  @ApiProperty({ minimum: 0 }) extraKmRateSnapshot!: number;
  @ApiProperty({ minimum: 0, description: 'Charge per started hour of late return' })
  lateReturnHourlyRateSnapshot!: number;
  @ApiProperty({ minimum: 0 }) depositAmount!: number;
  @ApiProperty() pickupBranchId!: string;
  @ApiProperty() returnBranchId!: string;
  @ApiProperty() pickupBranchName!: string;
  @ApiProperty() returnBranchName!: string;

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

  @ApiProperty({
    description:
      'Submit this fingerprint with the reservation to accept the displayed vehicle and price.',
  })
  fingerprint!: string;

  static fromQuote(quote: ReservationQuote): ReservationQuoteResponseDto {
    return {
      includedKmSnapshot: quote.includedKmSnapshot,
      extraKmRateSnapshot: quote.extraKmRateSnapshot,
      lateReturnHourlyRateSnapshot: quote.lateReturnHourlyRateSnapshot,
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
      depositAmount: quote.depositAmount,
      fingerprint: quote.fingerprint,
    };
  }
}
