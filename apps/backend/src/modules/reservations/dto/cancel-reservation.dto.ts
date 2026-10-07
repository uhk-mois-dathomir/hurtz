import { IsEmail, MaxLength } from 'class-validator';

export class CancelReservationDto {
  @IsEmail()
  @MaxLength(254)
  customerEmail!: string;
}
