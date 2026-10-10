import { ApiProperty } from '@nestjs/swagger';
import { Payment, PaymentKind, PaymentMethod, PaymentStatus } from '../entities/payment.entity';
export class PaymentResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) reservationId!: string;
  @ApiProperty({ enum: PaymentKind }) kind!: PaymentKind;
  @ApiProperty({ enum: PaymentStatus }) status!: PaymentStatus;
  @ApiProperty({ enum: PaymentMethod }) method!: PaymentMethod;
  @ApiProperty() amount!: number;
  @ApiProperty() currency!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) originalPaymentId!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) paidAt!: Date | null;
  @ApiProperty() createdAt!: Date;
  static fromEntity(this: void, payment: Payment): PaymentResponseDto {
    return {
      id: payment.id,
      reservationId: payment.reservationId,
      kind: payment.kind,
      status: payment.status,
      method: payment.method,
      amount: payment.amount,
      currency: payment.currency,
      originalPaymentId: payment.originalPaymentId,
      paidAt: payment.paidAt,
      createdAt: payment.createdAt,
    };
  }
}
