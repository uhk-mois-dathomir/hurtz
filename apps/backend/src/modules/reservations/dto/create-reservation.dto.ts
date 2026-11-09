import { IsUUID, IsOptional } from 'class-validator';

import { ReservationPeriodDto } from './reservation-period.dto';

export class CreateReservationDto extends ReservationPeriodDto {
  @IsOptional() @IsUUID() pickupBranchId?: string;
  @IsOptional() @IsUUID() returnBranchId?: string;

  @IsUUID()
  vehicleId!: string;
}
