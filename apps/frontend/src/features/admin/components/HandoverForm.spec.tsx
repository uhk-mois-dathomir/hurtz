// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

import { HandoverForm } from './HandoverForm';

afterEach(() => vi.unstubAllGlobals());

async function renderPickupForm(onSubmit: () => Promise<unknown>): Promise<{
  readonly root: Root;
  readonly form: HTMLFormElement;
}> {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(() => {
    root.render(
      <HandoverForm
        mode="pickup"
        title="Hand over"
        submitLabel="Confirm"
        odometerHint={52450}
        onSubmit={onSubmit}
      />,
    );
    return Promise.resolve();
  });
  const form = container.querySelector('form');
  if (form === null) throw new Error('Missing form');
  return { root, form };
}

async function click(input: HTMLInputElement | null): Promise<void> {
  if (input === null) throw new Error('Missing checkbox');
  await act(() => {
    input.click();
    return Promise.resolve();
  });
}

async function submit(form: HTMLFormElement): Promise<void> {
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

it('asks for notes when an inspection item is not ticked and sends the ticked items', async () => {
  const onSubmit = vi.fn(() => Promise.resolve());
  const { root, form } = await renderPickupForm(onSubmit);
  try {
    expect(form.querySelector<HTMLInputElement>('input[name="odometerKm"]')?.value).toBe('52450');
    await click(form.querySelector('input[name="documentsVerified"]'));
    await click(form.querySelector('input[name="inspection.EXTERIOR_WITHOUT_DAMAGE"]'));
    await submit(form);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(form.textContent).toContain('U každé nezaškrtnuté položky popište zjištěný stav');

    const notes = form.querySelector('textarea');
    if (notes === null) throw new Error('Missing notes');
    await act(() => {
      const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
      setValue?.set?.call(notes, 'Scratch on the rear bumper');
      notes.dispatchEvent(new Event('input', { bubbles: true }));
      return Promise.resolve();
    });
    await submit(form);
    expect(onSubmit).toHaveBeenCalledWith({
      odometerKm: 52450,
      fuelPercent: undefined,
      conditionNotes: 'Scratch on the rear bumper',
      inspectionChecklist: ['EXTERIOR_WITHOUT_DAMAGE'],
      documentsVerified: true,
    });
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
  }
});

it('does not hand the car over until the licence check is confirmed', async () => {
  const onSubmit = vi.fn(() => Promise.resolve());
  const { root, form } = await renderPickupForm(onSubmit);
  try {
    for (const item of form.querySelectorAll<HTMLInputElement>('input[name^="inspection."]')) {
      await click(item);
    }
    await submit(form);
    expect(onSubmit).not.toHaveBeenCalled();
    expect(form.querySelector('button[type="submit"]')?.hasAttribute('disabled')).toBe(true);
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
  }
});

it('uses isolated handover-checklist layout, electric battery label and respects server-side blocking', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const onSubmit = vi.fn(() => Promise.resolve());
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(() => {
      root.render(
        <HandoverForm
          mode="pickup"
          title="Hand over"
          submitLabel="Confirm"
          odometerHint={12000}
          fuelType="ELECTRIC"
          isBlocked
          blockedMessage="Profile incomplete"
          onSubmit={onSubmit}
        />,
      );
      return Promise.resolve();
    });
    const form = container.querySelector('form')!;
    expect(form.querySelector('fieldset.handover-checklist')).not.toBeNull();
    expect(form.querySelector('fieldset.checkbox-grid')).toBeNull();
    expect(form.querySelector('fieldset.handover-documents')).not.toBeNull();
    expect(form.textContent).toContain('Stav nabití (%)');
    expect(form.textContent).toContain('Profile incomplete');
    await click(form.querySelector('input[name="documentsVerified"]'));
    expect(form.querySelector('button[type="submit"]')?.hasAttribute('disabled')).toBe(true);
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
  }
});
