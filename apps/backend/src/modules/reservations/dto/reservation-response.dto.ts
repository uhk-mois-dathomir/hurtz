import { ApiProperty } from '@nestjs/swagger';

import { VehicleResponseDto } from '../../vehicles/dto/vehicle-response.dto';
import { Reservation, ReservationStatus } from '../entities/reservation.entity';

export class ReservationResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ type: VehicleResponseDto })
  vehicle!: VehicleResponseDto;

  @ApiProperty()
  customerName!: string;

  @ApiProperty()
  customerEmail!: string;

  @ApiProperty()
  startAt!: Date;

  @ApiProperty()
  endAt!: Date;

  @ApiProperty()
  totalPrice!: number;

  @ApiProperty({ enum: ReservationStatus })
  status!: ReservationStatus;

  @ApiProperty({ nullable: true })
  pickupAt!: Date | null;

  @ApiProperty({ nullable: true })
  pickupOdometerKm!: number | null;

  @ApiProperty({ nullable: true })
  returnAt!: Date | null;

  @ApiProperty({ nullable: true })
  returnOdometerKm!: number | null;

  static fromEntity(reservation: Reservation): ReservationResponseDto {
    return {
      id: reservation.id,
      vehicle: VehicleResponseDto.fromEntity(reservation.vehicle),
      customerName: reservation.customerName,
      customerEmail: reservation.customerEmail,
      startAt: reservation.startAt,
      endAt: reservation.endAt,
      totalPrice: reservation.totalPrice,
      status: reservation.status,
      pickupAt: reservation.pickupAt,
      pickupOdometerKm: reservation.pickupOdometerKm,
      returnAt: reservation.returnAt,
      returnOdometerKm: reservation.returnOdometerKm,
    };
  }
}
