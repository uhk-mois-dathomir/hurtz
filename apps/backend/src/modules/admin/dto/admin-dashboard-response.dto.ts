import { ReservationResponseDto } from '../../reservations/dto/reservation-response.dto';
import { VehicleBlockResponseDto } from '../../reservations/dto/vehicle-block-response.dto';
import { ApiProperty } from '@nestjs/swagger';

export class CurrencyRevenueDto {
  currency!: string;
  amount!: number;
}

export class AdminDashboardResponseDto {
  @ApiProperty({ type: [ReservationResponseDto] })
  upcomingReturns!: ReservationResponseDto[];
  @ApiProperty({ type: [VehicleBlockResponseDto] })
  upcomingMaintenance!: VehicleBlockResponseDto[];
  totalVehicles!: number;
  availableVehicles!: number;
  rentedVehicles!: number;
  maintenanceVehicles!: number;
  inactiveVehicles!: number;
  totalReservations!: number;
  activeReservations!: number;
  todayPickups!: number;
  todayReturns!: number;
  overdueRentals!: number;
  unpaidReservations!: number;
  @ApiProperty({ description: 'After-hours drop-offs reported and waiting for the staff check.' })
  awaitingInspection!: number;
  @ApiProperty({ description: 'Booked revenue in CZK only; no cross-currency addition.' })
  bookedRevenue!: number;
  @ApiProperty({ type: [CurrencyRevenueDto] })
  bookedRevenueByCurrency!: readonly CurrencyRevenueDto[];
}
