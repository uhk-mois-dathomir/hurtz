// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import type {
  AdminReservation,
  DriverVerification,
} from '../../reservations/api/reservation-admin.api';
import {
  getAdminReservation,
  getDriverVerification,
  getPickupReadiness,
  pickupReservation,
} from '../../reservations/api/reservation-admin.api';
import { AdminReservationDetailPage } from './AdminReservationDetailPage';

vi.mock('../../reservations/api/reservation-admin.api', () => ({
  getAdminReservation: vi.fn(),
  getDriverVerification: vi.fn(),
  getPickupReadiness: vi.fn(),
  pickupReservation: vi.fn(),
  returnReservation: vi.fn(),
  markNoShow: vi.fn(),
}));
vi.mock('../components/ReservationBilling', () => ({ ReservationBilling: () => null }));
vi.mock('../components/CustomerHandoverReports', () => ({
  CustomerHandoverReports: () => null,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('requires the licence check and refreshes the captured licence and fleet state after pickup', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const reservation: AdminReservation = {
    id: 'booking',
    reservationNumber: 'H-123',
    customerUserId: null,
    customerName: 'Customer',
    customerEmail: 'customer@example.invalid',
    vehicle: {
      id: 'vehicle',
      make: 'Skoda',
      model: 'Octavia',
      category: 'COMPACT',
      transmission: 'AUTOMATIC',
      fuelType: 'DIESEL',
      seats: 5,
      dailyRate: 1000,
      currency: 'CZK',
      branchName: 'Praha',
    },
    startAt: '2026-11-01T09:00:00Z',
    endAt: '2026-11-03T09:00:00Z',
    dailyRateSnapshot: 1000,
    rentalDays: 2,
    currency: 'CZK',
    totalPrice: 2000,
    bookedTotalPrice: 2000,
    balance: {
      amountDue: 2000,
      paidAmount: 0,
      remainingAmount: 2000,
      overpaidAmount: 0,
      paymentStatus: 'UNPAID',
    },
    status: 'CONFIRMED',
    cancelledAt: null,
    cancellationReason: null,
    afterHoursReturnReportedAt: null,
    afterHoursReturnNotes: null,
    afterHoursReturnInstructionsSnapshot: null,
    pickupAt: null,
    pickupOdometerKm: null,
    pickupFuelPercent: null,
    pickupConditionNotes: null,
    returnAt: null,
    returnOdometerKm: null,
    returnFuelPercent: null,
    returnConditionNotes: null,
    pickupBranchId: 'branch',
    returnBranchId: 'branch',
    pickupBranchNameSnapshot: 'Praha',
    returnBranchNameSnapshot: 'Praha',
  };
  const snapshot: DriverVerification = {
    snapshot: {
      customerUserId: 'customer',
      driverLicenseNumber: 'AB123456',
      driverLicenseValidUntil: '2030-12-31',
      driverLicenseCategories: ['B'],
      capturedAt: '2026-11-01T09:00:00Z',
    },
  };
  const pickedUp = { ...reservation, pickupAt: '2026-11-01T09:00:00Z', pickupOdometerKm: 0 };
  vi.mocked(getAdminReservation).mockResolvedValue(pickedUp);
  vi.mocked(pickupReservation).mockResolvedValue(pickedUp);
  vi.mocked(getDriverVerification).mockResolvedValue(snapshot);
  vi.mocked(getPickupReadiness).mockResolvedValue({
    canPickup: true,
    checks: [],
    driverReadiness: null,
    payment: {
      isPaid: false,
      remainingAmount: 2000,
      currency: 'CZK',
      paymentStatus: 'UNPAID',
    },
  });
  const client = new QueryClient({
    defaultOptions: { queries: { staleTime: Infinity, retry: false } },
  });
  client.setQueryData(['admin-reservation', 'booking'], reservation);
  client.setQueryData(['driver-verification', 'booking'], { snapshot: null });
  client.setQueryData(['fleet-vehicle', 'vehicle'], { status: 'AVAILABLE' });
  client.setQueryData(['fleet-vehicle-history', 'vehicle', 1], []);
  client.setQueryData(['vehicle-availability'], []);
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(() => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={['/admin/reservations/booking']}>
            <Routes>
              <Route
                path="/admin/reservations/:reservationId"
                element={<AdminReservationDetailPage />}
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
      return Promise.resolve();
    });
    const form = container.querySelector('form');
    if (!form) throw new Error('Missing pickup form');
    const documentsCheck = form.querySelector<HTMLInputElement>('input[name="documentsVerified"]');
    if (!documentsCheck) throw new Error('Missing licence confirmation');
    const checkboxes = [
      documentsCheck,
      ...form.querySelectorAll<HTMLInputElement>('input[name^="inspection."]'),
    ];
    for (const checkbox of checkboxes) {
      await act(() => {
        checkbox.click();
        return Promise.resolve();
      });
    }
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await vi.waitFor(() => expect(getDriverVerification).toHaveBeenCalledOnce());
    });
    expect(pickupReservation).toHaveBeenCalledOnce();
    expect(vi.mocked(pickupReservation).mock.calls[0]?.[1]).toMatchObject({
      documentsVerified: true,
      odometerKm: 0,
      inspectionChecklist: [
        'EXTERIOR_WITHOUT_DAMAGE',
        'INTERIOR_CLEAN',
        'LIGHTS_AND_TYRES_OK',
        'KEYS_AND_DOCUMENTS',
      ],
    });
    expect(client.getQueryData(['driver-verification', 'booking'])).toEqual(snapshot);
    expect(client.getQueryState(['fleet-vehicle', 'vehicle'])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['fleet-vehicle-history', 'vehicle', 1])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['vehicle-availability'])?.isInvalidated).toBe(true);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.textContent).toContain('AB123456');
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
    client.clear();
  }
});
