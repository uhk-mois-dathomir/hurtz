// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import type { FleetVehicle } from '../../../shared/api/types';
import { toFleetVehiclePatch } from '../api/fleet-updates';
import { EditFleetVehicleForm } from './EditFleetVehicleForm';

const rentedVehicle: FleetVehicle = {
  id: 'vehicle',
  make: 'Skoda',
  model: 'Octavia',
  registrationPlate: '1AB 2345',
  vin: 'TMBJG7NE7L0123456',
  category: 'COMPACT',
  transmission: 'AUTOMATIC',
  fuelType: 'DIESEL',
  seats: 5,
  dailyRate: 1290,
  currency: 'CZK',
  status: 'RENTED',
  isActive: true,
  odometerKm: 12500,
  branchName: 'Praha',
  latitude: null,
  longitude: null,
};

afterEach(() => vi.unstubAllGlobals());

it('saves a rented vehicle rate without sending protected odometer and rental status', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const onSave = vi.fn().mockResolvedValue(undefined);
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(() => {
      root.render(<EditFleetVehicleForm vehicle={rentedVehicle} onSave={onSave} />);
      return Promise.resolve();
    });
    const rate = container.querySelector<HTMLInputElement>('input[name="dailyRate"]');
    const form = container.querySelector('form');
    expect(rate).not.toBeNull();
    expect(form).not.toBeNull();
    if (!rate || !form) throw new Error('Missing vehicle form');
    expect(container.querySelector<HTMLInputElement>('input[name="odometerKm"]')?.readOnly).toBe(
      true,
    );
    await act(() => {
      rate.value = '1450,50';
      rate.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      return Promise.resolve();
    });
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ dailyRate: 1450.5 });
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
  }
});

it('does not persist a projected maintenance status during an unrelated location edit', () => {
  const vehicle = { ...rentedVehicle, status: 'MAINTENANCE' } satisfies FleetVehicle;
  expect(
    toFleetVehiclePatch(vehicle, { status: 'MAINTENANCE', odometerKm: 12500, latitude: 50 }),
  ).toEqual({ latitude: 50 });
});

it('preserves deliberate operational changes to an available vehicle', () => {
  const vehicle = { ...rentedVehicle, status: 'AVAILABLE' } satisfies FleetVehicle;
  expect(toFleetVehiclePatch(vehicle, { status: 'INACTIVE', odometerKm: 13000 })).toEqual({
    status: 'INACTIVE',
    odometerKm: 13000,
  });
});
