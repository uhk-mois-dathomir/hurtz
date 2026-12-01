import { ApiProperty } from '@nestjs/swagger';

import { PublicVehicleResponseDto } from '../../vehicles/dto/public-vehicle-response.dto';
import { Reservation, ReservationStatus } from '../entities/reservation.entity';
import { ReservationBalanceDto } from './reservation-balance.dto';

export class ReservationResponseDto {
  id!: string;

  @ApiProperty({ example: 'HZ-100000', readOnly: true })
  reservationNumber!: string;

  vehicle!: PublicVehicleResponseDto;

  customerName!: string;

  customerEmail!: string;

  startAt!: Date;

  endAt!: Date;

  dailyRateSnapshot!: number;

  rentalDays!: number;

  currency!: string;

  totalPrice!: number;

  @ApiProperty({ description: 'Price accepted when the reservation was booked.' })
  bookedTotalPrice!: number;

  balance!: ReservationBalanceDto;

  status!: ReservationStatus;

  cancelledAt!: Date | null;

  cancellationReason!: string | null;

  pickupAt!: Date | null;

  pickupOdometerKm!: number | null;

  returnAt!: Date | null;

  returnOdometerKm!: number | null;

  pickupBranchId!: string;

  returnBranchId!: string;

  pickupBranchNameSnapshot!: string;

  returnBranchNameSnapshot!: string;

  pickupFuelPercent!: number | null;

  returnFuelPercent!: number | null;

  pickupConditionNotes!: string | null;

  returnConditionNotes!: string | null;

  afterHoursReturnReportedAt!: Date | null;
  afterHoursReturnNotes!: string | null;
  afterHoursReturnInstructionsSnapshot!: string | null;

  static fromEntity(this: void, reservation: Reservation): ReservationResponseDto {
    return {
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
      afterHoursReturnReportedAt: reservation.afterHoursReturnReportedAt ?? null,
      afterHoursReturnNotes: reservation.afterHoursReturnNotes ?? null,
      afterHoursReturnInstructionsSnapshot:
        reservation.afterHoursReturnInstructionsSnapshot ?? null,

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
      bookedTotalPrice: reservation.bookedTotalPrice,
      balance: ReservationBalanceDto.fromEntity(reservation),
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
