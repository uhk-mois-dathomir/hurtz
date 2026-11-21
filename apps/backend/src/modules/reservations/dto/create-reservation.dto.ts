import { IsOptional, IsUUID } from 'class-validator';

import { ReservationPeriodDto } from './reservation-period.dto';

export class CreateReservationDto extends ReservationPeriodDto {
  @IsUUID()
  vehicleId!: string;

  @IsOptional()
  @IsUUID()
  pickupBranchId?: string;

  @IsOptional()
  @IsUUID()
  returnBranchId?: string;
}
