// @vitest-environment happy-dom

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

import { submitHandoverReport } from '../api/reservations.api';
import { HandoverReportForm } from './HandoverReportForm';

vi.mock('../api/reservations.api', () => ({ submitHandoverReport: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function renderForm(): Promise<{ readonly root: Root; readonly container: HTMLElement }> {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(() => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <HandoverReportForm
          reservationId="booking"
          stage="PICKUP"
          odometerHint={52450}
          isElectric={false}
        />
      </QueryClientProvider>,
    );
    return Promise.resolve();
  });
  return { root, container };
}

async function settle(action: () => void): Promise<void> {
  await act(async () => {
    action();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function findElement<T extends Element>(container: HTMLElement, selector: string): T {
  const element = container.querySelector<T>(selector);
  if (element === null) throw new Error(`Missing ${selector}`);
  return element;
}

function submit(container: HTMLElement): Promise<void> {
  return settle(() =>
    findElement(container, 'form').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    ),
  );
}

it('asks the customer to describe unticked items and sends the confirmed report', async () => {
  vi.mocked(submitHandoverReport).mockResolvedValue({
    id: 'report',
    stage: 'PICKUP',
    checklist: ['INTERIOR_CLEAN'],
    odometerKm: 52450,
    fuelPercent: null,
    conditionNotes: 'Scratch on the rear bumper',
    createdAt: '2026-12-08T10:00:00Z',
  });
  const { root, container } = await renderForm();
  try {
    expect(findElement<HTMLInputElement>(container, 'input[name="odometerKm"]').value).toBe(
      '52450',
    );
    await settle(() =>
      findElement<HTMLInputElement>(container, 'input[name="inspection.INTERIOR_CLEAN"]').click(),
    );
    await submit(container);
    expect(container.textContent).toContain('U každé nezaškrtnuté položky popište zjištěný stav');
    expect(submitHandoverReport).not.toHaveBeenCalled();

    const notes = findElement<HTMLTextAreaElement>(container, 'textarea');
    await settle(() => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
      setValue?.set?.call(notes, 'Scratch on the rear bumper');
      notes.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await submit(container);
    // The report is immutable, so it is sent only after an explicit confirmation.
    expect(submitHandoverReport).not.toHaveBeenCalled();
    const confirm = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Odeslat protokol',
    );
    if (confirm === undefined) throw new Error('Missing confirmation button');
    await settle(() => confirm.click());

    expect(submitHandoverReport).toHaveBeenCalledWith('booking', {
      stage: 'PICKUP',
      odometerKm: 52450,
      fuelPercent: undefined,
      checklist: ['INTERIOR_CLEAN'],
      conditionNotes: 'Scratch on the rear bumper',
    });
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
  }
});
