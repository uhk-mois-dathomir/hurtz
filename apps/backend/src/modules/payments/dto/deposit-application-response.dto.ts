import { ApiProperty } from '@nestjs/swagger';
import { DepositApplication } from '../entities/deposit-application.entity';
export class DepositApplicationResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) paymentId!: string;
  @ApiProperty({ format: 'uuid' }) reservationId!: string;
  @ApiProperty({ format: 'uuid' }) chargeId!: string;
  @ApiProperty() amount!: number;
  @ApiProperty() currency!: string;
  @ApiProperty() createdAt!: Date;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) voidedAt!: Date | null;
  static fromEntity(this: void, value: DepositApplication): DepositApplicationResponseDto {
    return {
      id: value.id,
      paymentId: value.paymentId,
      reservationId: value.reservationId,
      chargeId: value.chargeId,
      amount: value.amount,
      currency: value.currency,
      createdAt: value.createdAt,
      voidedAt: value.voidedAt,
    };
  }
}
