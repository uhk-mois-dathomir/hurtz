import { ApiProperty } from '@nestjs/swagger';
export class PaymentStatementDto {
  @ApiProperty({ format: 'uuid' }) reservationId!: string;
  @ApiProperty() currency!: string;
  @ApiProperty() baseRent!: number;
  @ApiProperty() chargesTotal!: number;
  @ApiProperty() totalDue!: number;
  @ApiProperty() rentalPaid!: number;
  @ApiProperty() rentalRemaining!: number;
  @ApiProperty() depositAmount!: number;
  @ApiProperty() depositApplied!: number;
  @ApiProperty() depositHeld!: number;
  @ApiProperty() depositRemaining!: number;
}
