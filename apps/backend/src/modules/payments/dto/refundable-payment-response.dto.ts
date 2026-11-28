export class RefundablePaymentResponseDto {
  paymentId!: string;
  currency!: string;
  remainingAmount!: number;
}
