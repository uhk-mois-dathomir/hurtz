import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { RefundPaymentDto } from './refund-payment.dto';
export class ApplyDepositDto extends RefundPaymentDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  chargeId!: string;
}
