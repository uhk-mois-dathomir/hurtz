import { Type } from 'class-transformer';
import { IsDate } from 'class-validator';

export class ReservationPeriodDto {
  @Type(() => Date)
  @IsDate()
  startAt!: Date;

  @Type(() => Date)
  @IsDate()
  endAt!: Date;
}
