// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

import { setLanguage } from '../../../shared/i18n/language-store';
import { ReservationBilling } from './ReservationBilling';

afterEach(() => {
  setLanguage('cs');
  vi.unstubAllGlobals();
});

it('translates payment method labels while preserving API enum values in the form', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setLanguage('cs');
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(() => {
      root.render(
        <QueryClientProvider client={client}>
          <ReservationBilling reservationId="booking" currency="CZK" />
        </QueryClientProvider>,
      );
      return Promise.resolve();
    });
    const options = [...container.querySelectorAll('select[name="method"] option')];
    expect(
      Object.fromEntries(
        options.map((option) => [option.getAttribute('value'), option.textContent]),
      ),
    ).toEqual({
      SIMULATED: 'Simulovaná platba',
      CASH: 'Hotově',
      BANK_TRANSFER: 'Bankovní převod',
    });
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
    client.clear();
  }
});
