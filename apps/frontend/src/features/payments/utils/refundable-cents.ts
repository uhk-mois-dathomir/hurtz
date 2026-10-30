import type { Payment } from '../api/payments.api';

export function refundableCents(payment: Payment, payments: readonly Payment[]): number {
  const refunded = payments
    .filter(
      (item) =>
        item.kind === 'REFUND' && item.status === 'PAID' && item.originalPaymentId === payment.id,
    )
    .reduce((sum, item) => sum + Math.round(item.amount * 100), 0);
  return Math.max(0, Math.round(payment.amount * 100) - refunded);
}
