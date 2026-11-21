import { IsEnum, IsIn, IsNumber, IsUUID, Max, Min } from 'class-validator';

import { MAX_MONEY_AMOUNT } from '../../../common/validation/money';
import { PaymentKind, PaymentMethod } from '../entities/payment.entity';

export class CreatePaymentDto {
  @IsUUID()
  reservationId!: string;

  @IsIn([PaymentKind.RENTAL])
  kind!: PaymentKind.RENTAL;

  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Amount must be a number with at most two decimal places.' },
  )
  @Min(0.01, { message: 'Amount must be at least 0.01.' })
  @Max(MAX_MONEY_AMOUNT, { message: 'Amount must not exceed 99,999,999.99.' })
  amount!: number;

  @IsEnum(PaymentMethod)
  method!: PaymentMethod;
}
