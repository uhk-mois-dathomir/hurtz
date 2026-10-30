// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { setLanguage } from '../../../shared/i18n/language-store';
import { VehicleGallery } from './VehicleGallery';

afterEach(() => {
  setLanguage('cs');
  vi.unstubAllGlobals();
});

it('renders public photo descriptions and handles broken images and empty galleries', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setLanguage('en');
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
  client.setQueryData(
    ['public-vehicle-images', 'car'],
    [
      {
        id: 'photo',
        url: 'https://example.invalid/car.jpg',
        description: 'Front view',
        position: 0,
      },
    ],
  );
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(() => {
      root.render(
        <QueryClientProvider client={client}>
          <VehicleGallery vehicleId="car" />
        </QueryClientProvider>,
      );

      return Promise.resolve();
    });
    expect(container.querySelector('img')?.alt).toBe('Front view');
    await act(() => {
      container.querySelector('img')?.dispatchEvent(new Event('error'));

      return Promise.resolve();
    });
    expect(container.textContent).toContain('Photo unavailable.');
    await act(async () => {
      client.setQueryData(['public-vehicle-images', 'car'], []);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.textContent).toContain('No photos available.');
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
    client.clear();
  }
});
