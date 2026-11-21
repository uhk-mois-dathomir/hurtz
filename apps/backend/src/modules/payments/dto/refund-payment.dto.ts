import { IsNumber, Max, Min } from 'class-validator';

import { MAX_MONEY_AMOUNT } from '../../../common/validation/money';

export class RefundPaymentDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(MAX_MONEY_AMOUNT)
  amount!: number;
}
