import type { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import {
  PaymentsControllerApplyDepositBody,
  PaymentsControllerCreateBody,
  PaymentsControllerListDepositApplicationsResponse,
  PaymentsControllerListResponse,
  PaymentsControllerListResponseItem,
  PaymentsControllerRefundBody,
  PaymentsControllerSetStatusBody,
  PaymentsControllerStatementResponse,
} from '../../../shared/api/generated/hurtz.zod';

export const paymentSchema = PaymentsControllerListResponseItem;
export const paymentStatementSchema = PaymentsControllerStatementResponse;

export type Payment = z.infer<typeof paymentSchema>;
export type PaymentStatement = z.infer<typeof paymentStatementSchema>;
export type DepositApplication = z.infer<
  typeof PaymentsControllerListDepositApplicationsResponse
>[number];
export type CreatePaymentInput = z.infer<typeof PaymentsControllerCreateBody>;
export type ApplyDepositInput = z.infer<typeof PaymentsControllerApplyDepositBody>;
export type PaymentStatusInput = z.infer<typeof PaymentsControllerSetStatusBody>;
export type RefundInput = z.infer<typeof PaymentsControllerRefundBody>;

const reservationPath = (reservationId: string): string =>
  '/api/payments/reservations/' + encodeURIComponent(reservationId);

export function getReservationPayments(reservationId: string): Promise<Payment[]> {
  return apiFetch(reservationPath(reservationId), PaymentsControllerListResponse);
}

export function getReservationStatement(reservationId: string): Promise<PaymentStatement> {
  return apiFetch(reservationPath(reservationId) + '/statement', paymentStatementSchema);
}

export function getDepositApplications(reservationId: string): Promise<DepositApplication[]> {
  return apiFetch(
    reservationPath(reservationId) + '/deposit-applications',
    PaymentsControllerListDepositApplicationsResponse,
  );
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

export function applyDeposit(
  paymentId: string,
  input: ApplyDepositInput,
): Promise<DepositApplication> {
  return apiFetch(
    '/api/payments/' + encodeURIComponent(paymentId) + '/deposit-applications',
    PaymentsControllerListDepositApplicationsResponse.element,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function voidDepositApplication(id: string): Promise<DepositApplication> {
  return apiFetch(
    '/api/payments/deposit-applications/' + encodeURIComponent(id) + '/void',
    PaymentsControllerListDepositApplicationsResponse.element,
    { method: 'PATCH' },
  );
}
