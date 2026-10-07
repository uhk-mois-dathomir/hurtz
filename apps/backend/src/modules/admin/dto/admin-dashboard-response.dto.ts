import { ApiProperty } from '@nestjs/swagger';

export class AdminDashboardResponseDto {
  @ApiProperty() totalVehicles!: number;
  @ApiProperty() availableVehicles!: number;
  @ApiProperty() rentedVehicles!: number;
  @ApiProperty() maintenanceVehicles!: number;
  @ApiProperty() inactiveVehicles!: number;
  @ApiProperty() totalReservations!: number;
  @ApiProperty() activeReservations!: number;
  @ApiProperty() todayPickups!: number;
  @ApiProperty() bookedRevenue!: number;
}
