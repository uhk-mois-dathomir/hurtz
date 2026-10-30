// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { setLanguage } from '../../../shared/i18n/language-store';
import { getBranches, searchAvailableVehicles } from '../api/vehicles.api';
import { VehicleSearchPage } from './VehicleSearchPage';

vi.mock('../api/vehicles.api', () => ({ getBranches: vi.fn(), searchAvailableVehicles: vi.fn() }));
afterEach(() => {
  setLanguage('cs');
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('requests subsequent pages and resets pagination on a submitted search', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setLanguage('en');
  vi.mocked(getBranches).mockResolvedValue([]);
  vi.mocked(searchAvailableVehicles).mockImplementation((filters) =>
    Promise.resolve({
      items: [],
      page: filters.page ?? 1,
      limit: filters.limit ?? 12,
      total: 150,
      hasMore: true,
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const container = document.createElement('div');
  const root = createRoot(container);
  const flush = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  };
  try {
    await act(() => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <VehicleSearchPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );

      return Promise.resolve();
    });
    await act(flush);
    const next = [...container.querySelectorAll('button')].find(
      (item) => item.textContent === 'Next',
    );
    expect(next).toBeDefined();
    await act(() => {
      next?.click();

      return Promise.resolve();
    });
    await act(flush);
    expect(searchAvailableVehicles).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2, limit: 12 }),
    );
    await act(() => {
      container
        .querySelector('form')
        ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

      return Promise.resolve();
    });
    await act(flush);
    expect(container.textContent).toContain('1–12');
    const calls = vi.mocked(searchAvailableVehicles).mock.calls;
    expect(calls[0]?.[0].startAt).toBe(calls[1]?.[0].startAt);
    expect(calls[0]?.[0].endAt).toBe(calls[1]?.[0].endAt);
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
    client.clear();
  }
});
