import { afterEach, expect, it, vi } from 'vitest';
import { getRefundablePayment } from './payments.api';
afterEach(() => vi.unstubAllGlobals());
it('loads the authoritative refundable balance with one request', async () => {
  const balance = { paymentId: 'payment', currency: 'CZK', remainingAmount: 75 };
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(balance)));
  vi.stubGlobal('fetch', fetchMock);
  expect(await getRefundablePayment('payment')).toEqual(balance);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/payments/payment/refundable');
});
