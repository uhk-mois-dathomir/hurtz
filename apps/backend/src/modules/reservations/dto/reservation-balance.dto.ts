import { ApiProperty } from '@nestjs/swagger';

import {
  calculateReservationBalance,
  ReservationPaymentStatus,
  type ReservationBalance,
} from '../domain/reservation-balance';
import type { Reservation } from '../entities/reservation.entity';

export class ReservationBalanceDto implements ReservationBalance {
  @ApiProperty({
    description: 'Rent owed: the current price, or 0 for a cancelled or missed booking.',
  })
  amountDue!: number;

  @ApiProperty({ description: 'Rental payments minus refunds.' })
  paidAmount!: number;

  remainingAmount!: number;

  @ApiProperty({ description: 'Paid beyond the amount due; to be refunded by the rental office.' })
  overpaidAmount!: number;

  @ApiProperty({ enum: ReservationPaymentStatus, enumName: 'ReservationPaymentStatus' })
  paymentStatus!: ReservationPaymentStatus;

  static fromEntity(this: void, reservation: Reservation): ReservationBalanceDto {
    return calculateReservationBalance({
      status: reservation.status,
      totalPrice: reservation.totalPrice,
      paidCents: reservation.rentalPaidCents ?? 0,
      pickupAt: reservation.pickupAt,
      endAt: reservation.endAt,
    });
  }
}
