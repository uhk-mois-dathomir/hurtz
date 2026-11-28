// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { setLanguage } from '../../../shared/i18n/language-store';
import { HomePage } from './HomePage';

afterEach(() => {
  setLanguage('cs');
  vi.unstubAllGlobals();
});
it('shows an explicitly closed branch as closed on every weekday', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setLanguage('en');
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  client.setQueryData(
    ['branches'],
    [
      {
        id: 'closed',
        name: 'Closed branch',
        address: null,
        latitude: null,
        longitude: null,
        openingHours: [],
        afterHoursReturnInstructions: null,
      },
    ],
  );
  client.setQueryData(['catalogue-summary'], { totalVehicles: 7, categories: [] });
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(() => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <HomePage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
      return Promise.resolve();
    });
    expect(container.querySelectorAll('.opening-hours dd')).toHaveLength(7);
    expect(
      [...container.querySelectorAll('.opening-hours dd')].every(
        (day) => day.textContent === 'Closed',
      ),
    ).toBe(true);
    expect(container.textContent).not.toContain('Opening hours are not published.');
    expect(container.querySelectorAll('h1')).toHaveLength(1);
    expect(container.textContent).toContain('7cars in our catalogue');
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
    client.clear();
  }
});

it('shows the matching Hurtz branch photo for each demo branch', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setLanguage('en');
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  client.setQueryData(
    ['branches'],
    [
      {
        id: 'moravske',
        name: 'Hurtz – Moravské Předměstí',
        address: null,
        latitude: null,
        longitude: null,
        openingHours: null,
        afterHoursReturnInstructions: null,
      },
      {
        id: 'kukleny',
        name: 'Hurtz – Kukleny',
        address: null,
        latitude: null,
        longitude: null,
        openingHours: null,
        afterHoursReturnInstructions: null,
      },
    ],
  );
  client.setQueryData(['catalogue-summary'], { totalVehicles: 2, categories: [] });
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(() => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <HomePage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
      return Promise.resolve();
    });
    const srcs = [...container.querySelectorAll<HTMLImageElement>('.branch-photo img')].map((img) =>
      img.getAttribute('src'),
    );
    expect(srcs).toEqual(['/images/branch-moravske-predmesti.webp', '/images/branch-kukleny.webp']);
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
    client.clear();
  }
});
