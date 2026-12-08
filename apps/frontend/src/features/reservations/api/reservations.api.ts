import type { z } from 'zod';

import { apiFetch } from '../../../shared/api/http';
import {
  ReservationsControllerChangeBody,
  ReservationsControllerGetHandoverReportsResponse,
  ReservationsControllerSubmitHandoverReportBody,
  ReservationsControllerSubmitHandoverReportResponse,
  ReservationsControllerQuoteChangeResponse,
} from '../../../shared/api/generated/hurtz.zod';
import {
  branchSchema,
  type Branch,
  myReservationsPageSchema,
  type MyReservation,
  reservationQuoteSchema,
  reservationSchema,
  type Page,
  type Reservation,
  type ReservationQuote,
} from '../../../shared/api/types';

export interface RentalPeriodInput {
  readonly vehicleId: string;
  readonly startAt: string;
  readonly endAt: string;
  readonly pickupBranchId?: string;
  readonly returnBranchId?: string;
}

export interface ConfirmReservationInput extends RentalPeriodInput {
  /** Fingerprint of the quote the customer actually saw and accepted. */
  readonly quoteFingerprint: string;
}

export interface MyReservationsQuery {
  readonly view?: 'upcoming' | 'active' | 'history';
  readonly page?: number;
  readonly limit?: number;
}

/**
 * Prices a rental without booking it. The server revalidates the returned
 * terms on confirmation, so the fingerprint must be replayed unchanged.
 */
export function quoteReservation(input: RentalPeriodInput): Promise<ReservationQuote> {
  return apiFetch('/api/reservations/quote', reservationQuoteSchema, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function createReservation(input: ConfirmReservationInput): Promise<Reservation> {
  return apiFetch('/api/reservations', reservationSchema, {
    method: 'POST',
    // The fingerprint identifies this exact booking attempt, so a retry or a
    // double submit returns the original reservation instead of a second one.
    headers: { 'Idempotency-Key': `web-${input.quoteFingerprint}` },
    body: JSON.stringify(input),
  });
}

export function getMyReservations(query: MyReservationsQuery = {}): Promise<Page<MyReservation>> {
  const params = new URLSearchParams();
  if (query.view !== undefined) params.set('view', query.view);
  if (query.page !== undefined) params.set('page', String(query.page));
  if (query.limit !== undefined) params.set('limit', String(query.limit));
  const suffix = params.size === 0 ? '' : `?${params.toString()}`;
  return apiFetch(`/api/reservations${suffix}`, myReservationsPageSchema);
}

export function getMyReservation(id: string): Promise<Reservation> {
  return apiFetch('/api/reservations/' + encodeURIComponent(id), reservationSchema);
}

export function cancelReservation(id: string, reason?: string): Promise<Reservation> {
  return apiFetch('/api/reservations/' + encodeURIComponent(id) + '/cancel', reservationSchema, {
    method: 'PATCH',
    body: JSON.stringify(reason === undefined ? {} : { reason }),
  });
}

export const reservationChangeQuoteSchema = ReservationsControllerQuoteChangeResponse;
export type ReservationChangeQuote = z.infer<typeof reservationChangeQuoteSchema>;
export type ChangeReservationInput = z.infer<typeof ReservationsControllerChangeBody>;

export interface RentalWindowInput {
  readonly startAt: string;
  readonly endAt: string;
}

/** Prices a new rental window for an existing booking without applying it. */
export function quoteReservationChange(
  id: string,
  input: RentalWindowInput,
): Promise<ReservationChangeQuote> {
  return apiFetch(
    '/api/reservations/' + encodeURIComponent(id) + '/change-quote',
    reservationChangeQuoteSchema,
    { method: 'POST', body: JSON.stringify(input) },
  );
}

export function changeReservation(id: string, input: ChangeReservationInput): Promise<Reservation> {
  return apiFetch('/api/reservations/' + encodeURIComponent(id) + '/change', reservationSchema, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function getReservationReturnBranch(id: string): Promise<Branch> {
  return apiFetch(`/api/reservations/${encodeURIComponent(id)}/return-branch`, branchSchema);
}
export function reportAfterHoursReturn(id: string, notes?: string): Promise<Reservation> {
  return apiFetch(
    `/api/reservations/${encodeURIComponent(id)}/after-hours-return`,
    reservationSchema,
    { method: 'POST', body: JSON.stringify({ notes }) },
  );
}

export const handoverReportsSchema = ReservationsControllerGetHandoverReportsResponse;
export type HandoverReports = z.infer<typeof handoverReportsSchema>;
export type HandoverReport = HandoverReports['reports'][number];
export type HandoverStage = HandoverReport['stage'];
export type HandoverReportInput = z.infer<typeof ReservationsControllerSubmitHandoverReportBody>;

const handoverReportsPath = (id: string): string =>
  `/api/reservations/${encodeURIComponent(id)}/handover-reports`;

/** The customer's own hand-over reports and the stages still open for reporting. */
export function getHandoverReports(id: string): Promise<HandoverReports> {
  return apiFetch(handoverReportsPath(id), handoverReportsSchema);
}

export function submitHandoverReport(
  id: string,
  input: HandoverReportInput,
): Promise<HandoverReport> {
  return apiFetch(handoverReportsPath(id), ReservationsControllerSubmitHandoverReportResponse, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}
