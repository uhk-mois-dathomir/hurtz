import { ApiProperty } from '@nestjs/swagger';

import { PublicVehicleResponseDto } from '../../vehicles/dto/public-vehicle-response.dto';
import { Reservation, ReservationStatus } from '../entities/reservation.entity';

export class ReservationResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ type: PublicVehicleResponseDto })
  vehicle!: PublicVehicleResponseDto;

  @ApiProperty()
  customerName!: string;

  @ApiProperty()
  customerEmail!: string;

  @ApiProperty()
  startAt!: Date;

  @ApiProperty()
  endAt!: Date;

  @ApiProperty()
  dailyRateSnapshot!: number;

  @ApiProperty()
  rentalDays!: number;

  @ApiProperty()
  currency!: string;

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

  static fromEntity(this: void, reservation: Reservation): ReservationResponseDto {
    return {
      id: reservation.id,
      vehicle:
        reservation.vehicleSnapshot ?? PublicVehicleResponseDto.fromEntity(reservation.vehicle),
      customerName: reservation.customerName,
      customerEmail: reservation.customerEmail,
      startAt: reservation.startAt,
      endAt: reservation.endAt,
      dailyRateSnapshot: reservation.dailyRateSnapshot,
      rentalDays: reservation.rentalDays,
      currency: reservation.currency,
      totalPrice: reservation.totalPrice,
      status: reservation.status,
      pickupAt: reservation.pickupAt,
      pickupOdometerKm: reservation.pickupOdometerKm,
      returnAt: reservation.returnAt,
      returnOdometerKm: reservation.returnOdometerKm,
    };
  }
}
