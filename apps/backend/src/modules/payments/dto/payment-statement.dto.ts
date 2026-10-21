import { ApiProperty } from '@nestjs/swagger';
export class PaymentStatementDto {
  @ApiProperty({ format: 'uuid' }) reservationId!: string;
  @ApiProperty() currency!: string;
  @ApiProperty() baseRent!: number;
  @ApiProperty() totalDue!: number;
  @ApiProperty() rentalPaid!: number;
  @ApiProperty() rentalRemaining!: number;
}
