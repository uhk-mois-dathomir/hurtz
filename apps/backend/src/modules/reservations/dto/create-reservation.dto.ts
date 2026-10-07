import { Type } from 'class-transformer';
import { IsDate, IsUUID } from 'class-validator';

export class CreateReservationDto {
  @IsUUID()
  vehicleId!: string;

  @Type(() => Date)
  @IsDate()
  startAt!: Date;

  @Type(() => Date)
  @IsDate()
  endAt!: Date;
}
