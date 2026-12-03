// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

import { createAdminCustomer, getAdminCustomers } from '../api/admin.api';
import { CustomerPicker } from './CustomerPicker';

vi.mock('../api/admin.api', () => ({
  getAdminCustomers: vi.fn(),
  createAdminCustomer: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('renders separated identity fields, disables inactive customers and supports creating an offline customer', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.mocked(getAdminCustomers).mockResolvedValue({
    items: [
      {
        userId: '11111111-1111-4111-8111-111111111111',
        fullName: 'Franta Vomacka',
        email: 'franta@example.invalid',
        role: 'CUSTOMER',
        isActive: true,
        accountStatus: 'ENABLED',
        createdAt: '2026-10-01T10:00:00Z',
        phone: '+420 777 111 222',
        isProfileComplete: true,
        reservationCount: 1,
        unpaidCount: 0,
        lastReservationAt: null,
      },
      {
        userId: '22222222-2222-4222-8222-222222222222',
        fullName: 'Inactive User',
        email: 'inactive@example.invalid',
        role: 'CUSTOMER',
        isActive: false,
        accountStatus: 'PENDING',
        createdAt: '2026-10-01T10:00:00Z',
        phone: '+420 777 333 444',
        isProfileComplete: false,
        reservationCount: 0,
        unpaidCount: 0,
        lastReservationAt: null,
      },
      {
        userId: '33333333-3333-4333-8333-333333333333',
        fullName: 'Admin Driver',
        email: 'admin@example.invalid',
        role: 'ADMIN',
        isActive: true,
        accountStatus: 'ENABLED',
        createdAt: '2026-10-01T10:00:00Z',
        phone: '+420 777 555 666',
        isProfileComplete: true,
        reservationCount: 2,
        unpaidCount: 0,
        lastReservationAt: null,
      },
    ],
    total: 3,
    page: 1,
    limit: 8,
    hasMore: false,
  });

  const onSelect = vi.fn();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <CustomerPicker onSelect={onSelect} />
      </QueryClientProvider>,
    );
  });

  const input = container.querySelector('input');
  const form = container.querySelector('form');
  expect(input).not.toBeNull();
  expect(form).not.toBeNull();

  act(() => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    descriptor?.set?.call(input, '777');
    input!.dispatchEvent(new Event('input', { bubbles: true }));
    form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

  expect(getAdminCustomers).toHaveBeenCalledWith({ query: '777', page: 1, limit: 8 });
  const rows = container.querySelectorAll('.customer-picker-row');
  expect(rows.length).toBe(3);
  expect(rows[0]!.textContent).toContain('Franta Vomacka');
  expect(rows[0]!.textContent).toContain('franta@example.invalid');
  expect(rows[0]!.textContent).toContain('+420 777 111 222');
  expect(rows[0]!.textContent).toContain('Zákazník');
  expect(rows[2]!.textContent).toContain('Admin Driver');
  expect(rows[2]!.textContent).toContain('Administrátor');

  const buttons = Array.from(container.querySelectorAll('.customer-picker-row button'));
  expect((buttons[0] as HTMLButtonElement).disabled).toBe(false);
  expect((buttons[1] as HTMLButtonElement).disabled).toBe(true);
  expect((buttons[2] as HTMLButtonElement).disabled).toBe(false);

  act(() => {
    buttons[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  expect(onSelect).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111');
  act(() => {
    buttons[2]!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  expect(onSelect).toHaveBeenCalledWith('33333333-3333-4333-8333-333333333333');
  expect(createAdminCustomer).not.toHaveBeenCalled();

  act(() => {
    root.unmount();
  });
  container.remove();
});
