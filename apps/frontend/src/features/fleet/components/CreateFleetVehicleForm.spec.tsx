// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

import type { Branch } from '../../../shared/api/types';
import { setLanguage } from '../../../shared/i18n/language-store';
import { CreateFleetVehicleForm } from './CreateFleetVehicleForm';

const branches: Branch[] = [
  {
    id: 'branch-praha',
    name: 'Praha',
    address: 'Václavské náměstí 1',
    latitude: 50.0832,
    longitude: 14.4356,
    isActive: true,
    timeZone: 'Europe/Prague',
    openingHours: null,
    afterHoursReturnInstructions: null,
  },
  {
    id: 'branch-brno',
    name: 'Brno',
    address: 'Náměstí Svobody 1',
    latitude: 49.1951,
    longitude: 16.6068,
    isActive: true,
    timeZone: 'Europe/Prague',
    openingHours: null,
    afterHoursReturnInstructions: null,
  },
];

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

it('uses a branch picker without manual coordinate fields and translates status options in Czech', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setLanguage('cs');
  const onCreate = vi.fn().mockResolvedValue(undefined);
  const container = document.createElement('div');
  const root = createRoot(container);

  try {
    await act(() => {
      root.render(
        <CreateFleetVehicleForm branches={branches} isPending={false} onCreate={onCreate} />,
      );
      return Promise.resolve();
    });

    expect(container.querySelector('input[name="latitude"]')).toBeNull();
    expect(container.querySelector('input[name="longitude"]')).toBeNull();

    const branchSelect = container.querySelector<HTMLSelectElement>('select[name="branchName"]');
    expect(branchSelect).not.toBeNull();
    expect(Array.from(branchSelect?.options ?? []).map((option) => option.textContent)).toEqual([
      'Vyberte pobočku',
      'Praha',
      'Brno',
    ]);

    const statusSelect = container.querySelector<HTMLSelectElement>('select[name="status"]');
    expect(statusSelect).not.toBeNull();
    expect(Array.from(statusSelect?.options ?? []).map((option) => option.textContent)).toEqual([
      'Dostupné',
      'Servis',
      'Neaktivní',
    ]);

    const plate = container.querySelector<HTMLInputElement>('input[name="registrationPlate"]');
    const vin = container.querySelector<HTMLInputElement>('input[name="vin"]');
    const make = container.querySelector<HTMLInputElement>('input[name="make"]');
    const model = container.querySelector<HTMLInputElement>('input[name="model"]');
    const form = container.querySelector('form');
    if (!plate || !vin || !make || !model || !branchSelect || !form) {
      throw new Error('Missing form controls');
    }

    await act(async () => {
      for (const [element, value] of [
        [plate, '1AB 2345'],
        [vin, 'TMBJG7NE7L0123456'],
        [make, 'Skoda'],
        [model, 'Octavia'],
        [branchSelect, 'Praha'],
      ] as const) {
        element.value = value;
        element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
      }
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(onCreate).toHaveBeenCalledExactlyOnceWith({
      registrationPlate: '1AB 2345',
      vin: 'TMBJG7NE7L0123456',
      currency: 'CZK',
      make: 'Skoda',
      model: 'Octavia',
      category: 'COMPACT',
      transmission: 'MANUAL',
      fuelType: 'PETROL',
      seats: 5,
      dailyRate: 1000,
      status: 'AVAILABLE',
      odometerKm: 0,
      branchName: 'Praha',
    });
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
  }
});
