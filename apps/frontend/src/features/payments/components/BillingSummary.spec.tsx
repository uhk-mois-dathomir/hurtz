// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

import { setLanguage } from '../../../shared/i18n/language-store';
import type { PaymentStatement } from '../api/payments.api';
import { BillingSummary } from './BillingSummary';

afterEach(() => {
  setLanguage('cs');
  vi.unstubAllGlobals();
});

it('explains a shortened rental as a price change and an overpayment to refund', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setLanguage('en');
  const statement: PaymentStatement = {
    reservationId: '7c1d4f61-4c0a-4c56-9a43-6a3e2b8f1d10',
    currency: 'CZK',
    bookedPrice: 6000,
    priceChange: -1500,
    currentPrice: 4500,
    amountDue: 4500,
    totalPaid: 6000,
    totalRefunded: 0,
    paidAmount: 6000,
    remainingAmount: 0,
    overpaidAmount: 1500,
    paymentStatus: 'OVERPAID',
    canCollectPayment: false,
  };
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(() => {
      root.render(<BillingSummary statement={statement} />);
      return Promise.resolve();
    });
    const lines = new Map<string, string>(
      [...container.querySelectorAll('.billing-lines > div')].map((line) => [
        line.querySelector('dt')?.textContent ?? '',
        line.querySelector('dd')?.textContent ?? '',
      ]),
    );
    expect([...lines.keys()]).toEqual([
      'Original price',
      'Price change',
      'Current price',
      'Total paid',
      'Refunded to the customer',
      'Overpayment to refund',
    ]);
    expect(lines.get('Price change')).toMatch(/^-/);
    expect(container.textContent).toContain('Overpaid · refund due');
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
  }
});
