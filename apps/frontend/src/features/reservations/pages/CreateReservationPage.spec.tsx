// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { defaultRentalInterval, toDateTimeLocal } from '../../../shared/utils/date';
import { CreateReservationPage } from './CreateReservationPage';

afterEach(() => vi.unstubAllGlobals());

it.each([
  ['?startAt=not-a-date&endAt=invalid', false],
  ['?startAt=2027-01-05T09:00:00Z&endAt=2027-01-07T09:00:00Z', true],
])('renders booking dates safely for %s', async (search, validDates) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const client = new QueryClient({
    defaultOptions: { queries: { enabled: false, staleTime: Infinity } },
  });
  client.setQueryData(['vehicle', 'vehicle'], {
    id: 'vehicle',
    make: 'Skoda',
    model: 'Octavia',
    category: 'COMPACT',
    transmission: 'AUTOMATIC',
    fuelType: 'DIESEL',
    seats: 5,
    dailyRate: 1290,
    currency: 'CZK',
    branchName: 'Praha',
  });
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(() => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={['/reserve/vehicle' + search]}>
            <Routes>
              <Route path="/reserve/:vehicleId" element={<CreateReservationPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
      return Promise.resolve();
    });
    const fallback = defaultRentalInterval();
    expect(container.querySelector<HTMLInputElement>('input[name="startAt"]')?.value).toBe(
      validDates ? toDateTimeLocal(new Date('2027-01-05T09:00:00Z')) : fallback.startAt,
    );
    expect(container.querySelector<HTMLInputElement>('input[name="endAt"]')?.value).toBe(
      validDates ? toDateTimeLocal(new Date('2027-01-07T09:00:00Z')) : fallback.endAt,
    );
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
    client.clear();
  }
});
