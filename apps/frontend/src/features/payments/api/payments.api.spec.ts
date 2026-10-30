import { afterEach, expect, it, vi } from 'vitest';
import { getAllReservationPayments, type Payment } from './payments.api';

afterEach(() => vi.unstubAllGlobals());

it('loads refunds from every page before calculating refund limits', async () => {
  const payment: Payment = {
    id: 'd2ecbb44-3f9c-4a56-840f-e7f172d2e3d2',
    reservationId: '93cb7c31-540b-4339-9a01-86d8bb167cc0',
    kind: 'RENTAL',
    status: 'PAID',
    method: 'CASH',
    amount: 100,
    currency: 'CZK',
    originalPaymentId: null,
    paidAt: '2026-10-30T12:00:00Z',
    createdAt: '2026-10-30T12:00:00Z',
  };
  const refund: Payment = {
    ...payment,
    id: '12eac737-313e-49ef-9539-82f453033d9c',
    kind: 'REFUND',
    amount: 25,
    originalPaymentId: payment.id,
  };
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ items: [payment], page: 1, limit: 50, total: null, hasMore: true }),
      ),
    )
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({ items: [refund], page: 2, limit: 50, total: null, hasMore: false }),
      ),
    );
  vi.stubGlobal('fetch', fetchMock);
  expect(await getAllReservationPayments(payment.reservationId)).toEqual([payment, refund]);
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
    `/api/payments/reservations/${payment.reservationId}?page=1&limit=50&includeTotal=false`,
    `/api/payments/reservations/${payment.reservationId}?page=2&limit=50&includeTotal=false`,
  ]);
});
