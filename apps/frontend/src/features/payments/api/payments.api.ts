import type { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import {
  PaymentsControllerCreateBody,
  PaymentsControllerListResponse,
  PaymentsControllerRefundBody,
  PaymentsControllerSetStatusBody,
  PaymentsControllerStatementResponse,
} from '../../../shared/api/generated/hurtz.zod';

export const paymentSchema = PaymentsControllerListResponse.shape.items.element;
export type PaymentPage = z.infer<typeof PaymentsControllerListResponse>;
export const paymentStatementSchema = PaymentsControllerStatementResponse;

export type Payment = z.infer<typeof paymentSchema>;
export type PaymentStatement = z.infer<typeof paymentStatementSchema>;
export type CreatePaymentInput = z.infer<typeof PaymentsControllerCreateBody>;
export type PaymentStatusInput = z.infer<typeof PaymentsControllerSetStatusBody>;
export type RefundInput = z.infer<typeof PaymentsControllerRefundBody>;

const reservationPath = (reservationId: string): string =>
  '/api/payments/reservations/' + encodeURIComponent(reservationId);

export function getReservationPayments(reservationId: string, page = 1): Promise<PaymentPage> {
  return apiFetch(
    `${reservationPath(reservationId)}?page=${page}&limit=50&includeTotal=false`,
    PaymentsControllerListResponse,
  );
}

/** Refund limits must include refunds outside the currently displayed page. */
export async function getAllReservationPayments(reservationId: string): Promise<Payment[]> {
  const payments: Payment[] = [];
  for (let page = 1; page <= 10_000; page += 1) {
    const result = await getReservationPayments(reservationId, page);
    payments.push(...result.items);
    if (!result.hasMore) return payments;
  }
  throw new Error('Payment history is too large to calculate a refund.');
}

export function getReservationStatement(reservationId: string): Promise<PaymentStatement> {
  return apiFetch(reservationPath(reservationId) + '/statement', paymentStatementSchema);
}

export function createPayment(input: CreatePaymentInput): Promise<Payment> {
  return apiFetch('/api/payments', paymentSchema, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function setPaymentStatus(id: string, input: PaymentStatusInput): Promise<Payment> {
  return apiFetch('/api/payments/' + encodeURIComponent(id) + '/status', paymentSchema, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function refundPayment(id: string, input: RefundInput): Promise<Payment> {
  return apiFetch('/api/payments/' + encodeURIComponent(id) + '/refunds', paymentSchema, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
