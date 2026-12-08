// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

import { queryKeys } from '../../../shared/api/query-keys';
import { setLanguage } from '../../../shared/i18n/language-store';
import type { CardGateway, PaymentStatement } from '../../payments';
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

async function readActionLabels(gateway: CardGateway): Promise<{
  readonly amount: string | undefined;
  readonly hasSelect: boolean;
  readonly labels: (string | null)[];
}> {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setLanguage('cs');
  const queryClient = new QueryClient();
  queryClient.setQueryData([queryKeys.cardGateway], gateway);
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <OfficePaymentForm
            statement={STATEMENT}
            reference="HZ-100125"
            onRecorded={async () => {}}
          />
        </QueryClientProvider>,
      );
      return Promise.resolve();
    });
    return {
      amount: container.querySelector<HTMLInputElement>('input[name="amount"]')?.value,
      hasSelect: container.querySelector('select') !== null,
      labels: [...container.querySelectorAll('button')].map((button) => button.textContent),
    };
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
  }
}

it('pre-fills the outstanding balance and offers one action per payment method', async () => {
  const form = await readActionLabels('SIMULATION');
  expect(form.amount).toBe('3500.00');
  expect(form.hasSelect).toBe(false);
  expect(form.labels).toEqual([
    'Potvrdit přijetí hotovosti',
    'Potvrdit přijetí převodu',
    'Otevřít demo platební bránu',
  ]);
});

it('offers the Stripe test-mode checkout once the real gateway is configured', async () => {
  const form = await readActionLabels('STRIPE');
  expect(form.labels.at(-1)).toBe('Zaplatit kartou přes Stripe (testovací režim)');
});
