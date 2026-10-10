import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { PaymentStatus } from '../entities/payment.entity';
export class UpdatePaymentStatusDto {
  @ApiProperty({ enum: [PaymentStatus.PAID, PaymentStatus.FAILED] })
  @IsIn([PaymentStatus.PAID, PaymentStatus.FAILED])
  status!: PaymentStatus.PAID | PaymentStatus.FAILED;
}
