import { expect, it } from 'vitest';
import type { Payment } from '../api/payments.api';
import { refundableCents } from './refundable-cents';

const payment: Payment = {
  id: 'original',
  reservationId: 'booking',
  kind: 'RENTAL',
  status: 'PAID',
  method: 'CASH',
  amount: 0.3,
  currency: 'CZK',
  originalPaymentId: null,
  createdAt: '2026-10-30T12:00:00Z',
  paidAt: '2026-10-30T12:00:00Z',
};

it('subtracts only paid refunds for the source using integer cents', () => {
  const refund: Payment = {
    ...payment,
    id: 'refund',
    kind: 'REFUND',
    originalPaymentId: payment.id,
    amount: 0.1,
  };
  expect(
    refundableCents(payment, [
      payment,
      refund,
      { ...refund, id: 'failed', status: 'FAILED' },
      { ...refund, id: 'other', originalPaymentId: 'other-source' },
    ]),
  ).toBe(20);
  expect(refundableCents(payment, [refund, { ...refund, id: 'second', amount: 0.2 }])).toBe(0);
});
