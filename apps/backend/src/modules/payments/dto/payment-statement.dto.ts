import { ApiProperty } from '@nestjs/swagger';

import { ReservationPaymentStatus } from '../../reservations/domain/reservation-balance';

/**
 * Complete server-side settlement of a reservation, so clients never add up
 * payments themselves.
 */
export class PaymentStatementDto {
  @ApiProperty({ format: 'uuid' })
  reservationId!: string;

  currency!: string;

  @ApiProperty({ description: 'Price accepted when the reservation was booked.' })
  bookedPrice!: number;

  @ApiProperty({ description: 'Current price minus the booked price after date changes.' })
  priceChange!: number;

  currentPrice!: number;

  @ApiProperty({
    description: 'Rent owed: the current price, or 0 for a cancelled or missed booking.',
  })
  amountDue!: number;

  @ApiProperty({ description: 'All paid rental payments before refunds.' })
  totalPaid!: number;

  @ApiProperty({ description: 'Paid refunds that have not been voided.' })
  totalRefunded!: number;

  @ApiProperty({ description: 'Net amount held: totalPaid minus totalRefunded.' })
  paidAmount!: number;

  remainingAmount!: number;

  @ApiProperty({ description: 'Held beyond the amount due and still to be refunded.' })
  overpaidAmount!: number;

  @ApiProperty({ enum: ReservationPaymentStatus, enumName: 'ReservationPaymentStatus' })
  paymentStatus!: ReservationPaymentStatus;

  @ApiProperty({ description: 'A rental payment can be recorded now.' })
  canCollectPayment!: boolean;
}
