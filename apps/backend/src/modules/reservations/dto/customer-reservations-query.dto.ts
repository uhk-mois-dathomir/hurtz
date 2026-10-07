import { IsEmail } from 'class-validator';

export class CustomerReservationsQueryDto {
  @IsEmail()
  email!: string;
}
