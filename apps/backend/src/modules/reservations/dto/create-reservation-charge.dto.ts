import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsNumber, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { ReservationChargeKind } from '../entities/reservation-charge.entity';
export class CreateReservationChargeDto {
  @ApiProperty({ enum: ReservationChargeKind })
  @IsEnum(ReservationChargeKind)
  kind!: ReservationChargeKind;
  @ApiProperty({ maxLength: 500 }) @IsString() @MaxLength(500) @Matches(/\S/) description!: string;
  @ApiProperty({ minimum: 0.01, maximum: 99999999.99 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(99999999.99)
  amount!: number;
}
