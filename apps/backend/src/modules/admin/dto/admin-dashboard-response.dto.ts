import { ApiProperty } from '@nestjs/swagger';

export class CurrencyRevenueDto {
  @ApiProperty() currency!: string;
  @ApiProperty() amount!: number;
}

export class AdminDashboardResponseDto {
  @ApiProperty() totalVehicles!: number;
  @ApiProperty() availableVehicles!: number;
  @ApiProperty() rentedVehicles!: number;
  @ApiProperty() maintenanceVehicles!: number;
  @ApiProperty() inactiveVehicles!: number;
  @ApiProperty() totalReservations!: number;
  @ApiProperty() activeReservations!: number;
  @ApiProperty() todayPickups!: number;
  @ApiProperty({ description: 'Booked revenue in CZK only; no cross-currency addition.' })
  bookedRevenue!: number;
  @ApiProperty({ type: [CurrencyRevenueDto] })
  bookedRevenueByCurrency!: readonly CurrencyRevenueDto[];
}
