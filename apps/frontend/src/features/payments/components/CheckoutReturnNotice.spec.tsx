// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';

import { confirmCheckoutSession } from '../api/payments.api';
import { CheckoutReturnNotice } from './CheckoutReturnNotice';

vi.mock('../api/payments.api', () => ({ confirmCheckoutSession: vi.fn() }));

const SETTLE_DELAY_MS = 20;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function renderAt(url: string): Promise<{ text: string; unmount: () => Promise<void> }> {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(() => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={[url]}>
          <CheckoutReturnNotice />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    return Promise.resolve();
  });
  // The confirmation and the refresh that follows it settle over several ticks.
  await act(() => new Promise((resolve) => setTimeout(resolve, SETTLE_DELAY_MS)));
  return {
    text: container.textContent,
    unmount: () =>
      act(() => {
        root.unmount();
        return Promise.resolve();
      }),
  };
}

it('lets the server decide whether the returned checkout was paid', async () => {
  vi.mocked(confirmCheckoutSession).mockResolvedValue({ status: 'PAID', payment: null });
  const notice = await renderAt('/reservations/booking?checkout=success&session_id=cs_test_1');
  try {
    expect(confirmCheckoutSession).toHaveBeenCalledWith('cs_test_1');
    expect(notice.text).toContain('Platba byla přijata');
  } finally {
    await notice.unmount();
  }
});

it('explains a payment that had to be sent back to the card', async () => {
  vi.mocked(confirmCheckoutSession).mockResolvedValue({ status: 'REFUNDED', payment: null });
  const notice = await renderAt('/reservations/booking?checkout=success&session_id=cs_test_2');
  try {
    expect(notice.text).toContain('platba vrácena zpět na kartu');
  } finally {
    await notice.unmount();
  }
});

it('never contacts the gateway for a cancelled checkout or an ordinary visit', async () => {
  const cancelled = await renderAt('/reservations/booking?checkout=cancelled');
  const ordinary = await renderAt('/reservations/booking');
  try {
    expect(cancelled.text).toContain('Platba kartou byla zrušena');
    expect(ordinary.text).toBe('');
    expect(confirmCheckoutSession).not.toHaveBeenCalled();
  } finally {
    await cancelled.unmount();
    await ordinary.unmount();
  }
});
