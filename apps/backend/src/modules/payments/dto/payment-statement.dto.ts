import { ApiProperty } from '@nestjs/swagger';

export class PaymentStatementDto {
  @ApiProperty({ format: 'uuid' })
  reservationId!: string;

  currency!: string;

  baseRent!: number;

  totalDue!: number;

  rentalPaid!: number;

  rentalRemaining!: number;
}
