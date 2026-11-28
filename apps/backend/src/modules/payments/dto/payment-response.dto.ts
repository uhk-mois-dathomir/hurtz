import { ApiProperty } from '@nestjs/swagger';

import { Payment, PaymentKind, PaymentMethod, PaymentStatus } from '../entities/payment.entity';

export class PaymentResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  reservationId!: string;

  kind!: PaymentKind;

  @ApiProperty({ enum: [...Object.values(PaymentStatus), 'VOIDED'] })
  status!: PaymentStatus | 'VOIDED';

  voidedAt!: Date | null;

  method!: PaymentMethod;

  amount!: number;

  currency!: string;

  @ApiProperty({ format: 'uuid' })
  originalPaymentId!: string | null;

  paidAt!: Date | null;

  createdAt!: Date;

  static fromEntity(this: void, payment: Payment): PaymentResponseDto {
    return {
      id: payment.id,
      reservationId: payment.reservationId,
      kind: payment.kind,
      status: payment.voidRecord ? 'VOIDED' : payment.status,
      voidedAt: payment.voidRecord?.createdAt ?? null,
      method: payment.method,
      amount: payment.amount,
      currency: payment.currency,
      originalPaymentId: payment.originalPaymentId,
      paidAt: payment.paidAt,
      createdAt: payment.createdAt,
    };
  }
}
