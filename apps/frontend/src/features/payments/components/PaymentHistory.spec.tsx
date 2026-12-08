// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { setLanguage } from '../../../shared/i18n/language-store';
import { changePage, currentPage } from '../../../test/pagination';
import type { Payment } from '../api/payments.api';
import { PaymentHistory } from './PaymentHistory';

afterEach(() => {
  setLanguage('cs');
  vi.unstubAllGlobals();
});

it('shows customer payments, refunds and dates with pagination', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setLanguage('en');
  const payment: Payment = {
    id: 'payment',
    reservationId: 'booking',
    kind: 'RENTAL',
    status: 'PAID',
    method: 'CASH',
    amount: 100,
    currency: 'CZK',
    voidedAt: null,
    provider: null,
    originalPaymentId: null,
    createdAt: '2026-10-30T12:00:00Z',
    paidAt: '2026-10-30T12:00:00Z',
  };
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  client.setQueryData(['reservation-payments', 'booking', 1], {
    items: [payment],
    page: 1,
    limit: 50,
    total: null,
    hasMore: true,
  });
  client.setQueryData(['reservation-payments', 'booking', 2], {
    items: [
      { ...payment, id: 'refund', kind: 'REFUND', amount: 25, originalPaymentId: payment.id },
    ],
    page: 2,
    limit: 50,
    total: null,
    hasMore: false,
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(() => {
      root.render(
        <QueryClientProvider client={client}>
          <PaymentHistory reservationId="booking" />
        </QueryClientProvider>,
      );

      return Promise.resolve();
    });
    expect(container.textContent).toContain('RENTAL');
    expect(container.textContent).toContain('PAID');
    expect(container.textContent).toContain('Created:');
    expect(container.textContent).toContain('2026');
    await act(() => {
      changePage(container, 2);

      return Promise.resolve();
    });
    expect(container.textContent).toContain('REFUND');
    expect(currentPage(container)).toBe(2);
    expect(container.querySelector('form')).toBeNull();
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
    client.clear();
  }
});
