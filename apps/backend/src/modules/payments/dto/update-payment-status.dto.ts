import { IsIn } from 'class-validator';

import { PaymentStatus } from '../entities/payment.entity';

export class UpdatePaymentStatusDto {
  @IsIn([PaymentStatus.PAID, PaymentStatus.FAILED])
  status!: PaymentStatus.PAID | PaymentStatus.FAILED;
}
