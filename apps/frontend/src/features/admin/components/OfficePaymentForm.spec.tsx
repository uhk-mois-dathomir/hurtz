// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

import { setLanguage } from '../../../shared/i18n/language-store';
import type { PaymentStatement } from '../../payments';
import { OfficePaymentForm } from './OfficePaymentForm';

const STATEMENT: PaymentStatement = {
  reservationId: '7c1d4f61-4c0a-4c56-9a43-6a3e2b8f1d10',
  currency: 'CZK',
  bookedPrice: 4500,
  priceChange: 0,
  currentPrice: 4500,
  amountDue: 4500,
  totalPaid: 1000,
  totalRefunded: 0,
  paidAmount: 1000,
  remainingAmount: 3500,
  overpaidAmount: 0,
  paymentStatus: 'PARTIALLY_PAID',
  canCollectPayment: true,
};

afterEach(() => {
  setLanguage('cs');
  vi.unstubAllGlobals();
});

it('pre-fills the outstanding balance and offers one action per payment method', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setLanguage('cs');
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(() => {
      root.render(
        <OfficePaymentForm
          statement={STATEMENT}
          reference="HZ-100125"
          onRecorded={async () => {}}
        />,
      );
      return Promise.resolve();
    });
    expect(container.querySelector<HTMLInputElement>('input[name="amount"]')?.value).toBe(
      '3500.00',
    );
    expect(container.querySelector('select')).toBeNull();
    expect([...container.querySelectorAll('button')].map((button) => button.textContent)).toEqual([
      'Potvrdit přijetí hotovosti',
      'Potvrdit přijetí převodu',
      'Otevřít demo platební bránu',
    ]);
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
  }
});
