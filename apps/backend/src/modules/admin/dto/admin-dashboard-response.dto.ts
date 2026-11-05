import { ApiProperty } from '@nestjs/swagger';

export class CurrencyRevenueDto {
  currency!: string;
  amount!: number;
}

export class AdminDashboardResponseDto {
  totalVehicles!: number;
  availableVehicles!: number;
  rentedVehicles!: number;
  maintenanceVehicles!: number;
  inactiveVehicles!: number;
  totalReservations!: number;
  activeReservations!: number;
  todayPickups!: number;
  @ApiProperty({ description: 'Booked revenue in CZK only; no cross-currency addition.' })
  bookedRevenue!: number;
  @ApiProperty({ type: [CurrencyRevenueDto] })
  bookedRevenueByCurrency!: readonly CurrencyRevenueDto[];
}
