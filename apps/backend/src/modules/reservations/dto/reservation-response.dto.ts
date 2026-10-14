import { ApiProperty } from '@nestjs/swagger';

import { PublicVehicleResponseDto } from '../../vehicles/dto/public-vehicle-response.dto';
import { Reservation, ReservationStatus } from '../entities/reservation.entity';

export class ReservationResponseDto {
  @ApiProperty({ example: 'HZ-100000', readOnly: true }) reservationNumber!: string;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Total included kilometres; null means unlimited',
  })
  includedKmSnapshot!: number | null;
  @ApiProperty({ minimum: 0 }) extraKmRateSnapshot!: number;
  @ApiProperty({ minimum: 0, description: 'Charge per started hour of late return' })
  lateReturnHourlyRateSnapshot!: number;
  @ApiProperty({ minimum: 0 }) depositAmountSnapshot!: number;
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

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  cancelledAt!: Date | null;

  @ApiProperty({ type: String, nullable: true })
  cancellationReason!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  pickupAt!: Date | null;

  @ApiProperty({ type: Number, nullable: true })
  pickupOdometerKm!: number | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  returnAt!: Date | null;

  @ApiProperty({ type: Number, nullable: true })
  returnOdometerKm!: number | null;

  @ApiProperty()
  pickupBranchId!: string;

  @ApiProperty()
  returnBranchId!: string;

  @ApiProperty()
  pickupBranchNameSnapshot!: string;

  @ApiProperty()
  returnBranchNameSnapshot!: string;

  @ApiProperty({ type: Number, nullable: true })
  pickupFuelPercent!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  returnFuelPercent!: number | null;

  @ApiProperty({ type: String, nullable: true })
  pickupConditionNotes!: string | null;

  @ApiProperty({ type: String, nullable: true })
  returnConditionNotes!: string | null;

  static fromEntity(this: void, reservation: Reservation): ReservationResponseDto {
    return {
      includedKmSnapshot: reservation.includedKmSnapshot,
      extraKmRateSnapshot: reservation.extraKmRateSnapshot,
      lateReturnHourlyRateSnapshot: reservation.lateReturnHourlyRateSnapshot,
      id: reservation.id,
      reservationNumber: reservation.reservationNumber,
      pickupBranchId: reservation.pickupBranchId,
      returnBranchId: reservation.returnBranchId,
      pickupBranchNameSnapshot: reservation.pickupBranchNameSnapshot,
      returnBranchNameSnapshot: reservation.returnBranchNameSnapshot,
      pickupFuelPercent: reservation.pickupFuelPercent,
      returnFuelPercent: reservation.returnFuelPercent,
      pickupConditionNotes: reservation.pickupConditionNotes,
      returnConditionNotes: reservation.returnConditionNotes,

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
      depositAmountSnapshot: reservation.depositAmountSnapshot,
      status: reservation.status,
      cancelledAt: reservation.cancelledAt,
      cancellationReason: reservation.cancellationReason,
      pickupAt: reservation.pickupAt,
      pickupOdometerKm: reservation.pickupOdometerKm,
      returnAt: reservation.returnAt,
      returnOdometerKm: reservation.returnOdometerKm,
    };
  }
}
