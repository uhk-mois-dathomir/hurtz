import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsNumber, IsUUID, Max, Min } from 'class-validator';

import { MAX_MONEY_AMOUNT } from '../../../common/validation/money';
import { PaymentMethod } from '../entities/payment.entity';

/** Methods the rental office confirms in person; card payments go through POST /payments/card. */
export const OFFICE_PAYMENT_METHODS = [PaymentMethod.CASH, PaymentMethod.BANK_TRANSFER] as const;
export type OfficePaymentMethod = (typeof OFFICE_PAYMENT_METHODS)[number];

export class PaymentAmountDto {
  @IsUUID()
  reservationId!: string;

  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'Amount must be a number with at most two decimal places.' },
  )
  @Min(0.01, { message: 'Amount must be at least 0.01.' })
  @Max(MAX_MONEY_AMOUNT, { message: 'Amount must not exceed 99,999,999.99.' })
  amount!: number;
}

/** An administrator confirms that cash or a bank transfer has actually been received. */
export class CreatePaymentDto extends PaymentAmountDto {
  @ApiProperty({ enum: OFFICE_PAYMENT_METHODS, enumName: 'OfficePaymentMethod' })
  @IsIn(OFFICE_PAYMENT_METHODS)
  method!: OfficePaymentMethod;
}

/**
 * Card payment approved by the demo gateway. Customers must pay exactly the
 * remaining balance they were shown; administrators may take a partial amount.
 */
export class CreateCardPaymentDto extends PaymentAmountDto {}
