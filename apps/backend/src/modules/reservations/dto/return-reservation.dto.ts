import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min } from 'class-validator';

export class ReturnReservationDto {
  @ApiProperty({ minimum: 0, example: 43120 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  odometerKm!: number;
}
