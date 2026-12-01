import type { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import {
  PaymentsControllerCreateBody,
  PaymentsControllerRecordCardPaymentBody,
  PaymentsControllerRefundableResponse,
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
/** Cash or a bank transfer the rental office has actually received. */
export type OfficePaymentInput = z.infer<typeof PaymentsControllerCreateBody>;
export type OfficePaymentMethod = OfficePaymentInput['method'];
export type CardPaymentInput = z.infer<typeof PaymentsControllerRecordCardPaymentBody>;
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

export function getReservationStatement(reservationId: string): Promise<PaymentStatement> {
  return apiFetch(reservationPath(reservationId) + '/statement', paymentStatementSchema);
}

export function recordOfficePayment(input: OfficePaymentInput): Promise<Payment> {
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

export function getRefundablePayment(id: string) {
  return apiFetch(
    `/api/payments/${encodeURIComponent(id)}/refundable`,
    PaymentsControllerRefundableResponse,
  );
}
/**
 * Records a card payment approved by the demo gateway. Card details never leave
 * the browser; a customer may only pay the exact balance the server reported.
 */
export function recordCardPayment(input: CardPaymentInput): Promise<Payment> {
  return apiFetch('/api/payments/card', paymentSchema, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function voidRefund(id: string): Promise<Payment> {
  return apiFetch(`/api/payments/${encodeURIComponent(id)}/void-refund`, paymentSchema, {
    method: 'POST',
  });
}
