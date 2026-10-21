import { ApiProperty } from '@nestjs/swagger';

import { ReservationResponseDto } from './reservation-response.dto';
import { Reservation } from '../entities/reservation.entity';

/**
 * Administrator view of a reservation. It adds the owning account so the back
 * office can open the customer's driver profile before the car is handed over;
 * the licence snapshot cannot serve that purpose because it is only captured at
 * pick-up. The account is null once the customer has deleted it.
 */
export class AdminReservationResponseDto extends ReservationResponseDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description: 'Account the reservation belongs to; null for a deleted account',
  })
  customerUserId!: string | null;

  static fromReservation(this: void, reservation: Reservation): AdminReservationResponseDto {
    return {
      ...ReservationResponseDto.fromEntity(reservation),
      customerUserId: reservation.customerUserId,
    };
  }
}
