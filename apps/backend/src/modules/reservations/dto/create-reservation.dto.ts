import { Type } from 'class-transformer';
import { IsDate, IsEmail, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class CreateReservationDto {
  @IsUUID()
  vehicleId!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(120)
  customerName!: string;

  @IsEmail()
  @MaxLength(254)
  customerEmail!: string;

  @Type(() => Date)
  @IsDate()
  startAt!: Date;

  @Type(() => Date)
  @IsDate()
  endAt!: Date;
}
