// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { setLanguage } from '../../../shared/i18n/language-store';
import { refundPayment, type Payment } from '../../payments';
import { RefundPaymentForm } from './RefundPaymentForm';

vi.mock('../../payments', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../payments')>()),
  refundPayment: vi.fn(),
}));
afterEach(() => {
  setLanguage('cs');
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const payment: Payment = {
  id: 'original',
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

it('accepts a partial amount and rejects amounts exceeding the remaining balance', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setLanguage('en');
  vi.mocked(refundPayment).mockResolvedValue(payment);
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  client.setQueryData(['payment-refundable', payment.id], {
    paymentId: payment.id,
    currency: payment.currency,
    remainingAmount: 75,
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  const onRefunded = vi.fn().mockResolvedValue(undefined);
  try {
    await act(() => {
      root.render(
        <QueryClientProvider client={client}>
          <RefundPaymentForm payment={payment} onRefunded={onRefunded} />
        </QueryClientProvider>,
      );

      return Promise.resolve();
    });
    const input = container.querySelector('input');
    const form = container.querySelector('form');
    if (input === null || form === null) throw new Error('Refund form missing');
    const submitAmount = async (value: string) => {
      await act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
          input,
          value,
        );
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));

        return Promise.resolve();
      });
      await act(() => {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

        return Promise.resolve();
      });
    };
    await submitAmount('76');
    expect(refundPayment).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Refund exceeds the remaining amount');
    await submitAmount('10,50');
    expect(refundPayment).not.toHaveBeenCalled();
    await act(() => {
      const cancel = [...container.querySelectorAll<HTMLButtonElement>('wa-dialog button')].find(
        (b) => b.textContent?.trim() === 'Keep as it is',
      );
      cancel?.click();
      return Promise.resolve();
    });
    expect(refundPayment).not.toHaveBeenCalled();
    await submitAmount('10,50');
    await act(() => {
      container.querySelector<HTMLButtonElement>('wa-dialog button')?.click();
      return Promise.resolve();
    });
    expect(refundPayment).toHaveBeenCalledWith('original', { amount: 10.5 });
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
    client.clear();
  }
});

it('refunds the remaining amount and refreshes billing after an earlier partial refund', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setLanguage('en');
  const refund: Payment = {
    ...payment,
    id: 'refund',
    kind: 'REFUND',
    originalPaymentId: payment.id,
    amount: 25,
  };
  vi.mocked(refundPayment).mockResolvedValue(refund);
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  client.setQueryData(['payment-refundable', payment.id], {
    paymentId: payment.id,
    currency: payment.currency,
    remainingAmount: 75,
  });
  const onRefunded = vi.fn().mockResolvedValue(undefined);
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(() => {
      root.render(
        <QueryClientProvider client={client}>
          <RefundPaymentForm payment={payment} onRefunded={onRefunded} />
        </QueryClientProvider>,
      );

      return Promise.resolve();
    });
    const button = [...container.querySelectorAll('button')].find(
      (item) => item.textContent === 'Refund remaining amount',
    );
    expect(button).toBeDefined();
    await act(() => {
      button?.click();

      return Promise.resolve();
    });
    expect(refundPayment).not.toHaveBeenCalled();
    await act(() => {
      container.querySelector<HTMLButtonElement>('wa-dialog button')?.click();
      return Promise.resolve();
    });
    expect(refundPayment).toHaveBeenCalledWith('original', { amount: 75 });
    expect(onRefunded).toHaveBeenCalledOnce();
    await act(async () => {
      client.setQueryData(['payment-refundable', payment.id], {
        paymentId: payment.id,
        currency: payment.currency,
        remainingAmount: 0,
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.textContent).toContain('Fully refunded');
    expect(container.querySelector('button')).toBeNull();
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
    client.clear();
  }
});
