// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { ApiError } from '../../../shared/api/http';
import type { Branch } from '../../../shared/api/types';
import { setLanguage } from '../../../shared/i18n/language-store';
import { BranchForm } from './BranchForm';

const branch: Branch = {
  id: 'branch',
  name: 'Praha',
  address: null,
  latitude: null,
  longitude: null,
  isActive: true,
  timeZone: 'Europe/Prague',
  openingHours: null,
  afterHoursReturnInstructions: 'Use the marked key box.',
};
afterEach(() => {
  setLanguage('cs');
  vi.unstubAllGlobals();
});
it('keeps server field failures translatable after switching languages', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setLanguage('cs');
  const onSubmit = vi.fn().mockRejectedValue(
    new ApiError('Invalid', 400, {
      afterHoursReturnInstructions: [
        'afterHoursReturnInstructions must be shorter than or equal to 1000 characters',
      ],
    }),
  );
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => {
      await Promise.resolve();
      root.render(
        <BranchForm branch={branch} title="Test" submitLabel="Save" onSubmit={onSubmit} />,
      );
    });
    await act(async () => {
      await Promise.resolve();
      container
        .querySelector('form')
        ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onSubmit).toHaveBeenCalledOnce();
    expect(container.textContent).toContain('Zadejte nejvýše 1000 znaků.');
    await act(() => {
      setLanguage('en');
      return Promise.resolve();
    });
    expect(container.textContent).toContain(
      'afterHoursReturnInstructions must be shorter than or equal to 1000 characters',
    );
    expect(container.textContent).not.toContain('Zadejte nejvýše');
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
  }
});
it('explicitly sends null when an administrator disables key drop', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const onSubmit = vi.fn().mockResolvedValue(undefined);
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(async () => {
      await Promise.resolve();
      root.render(
        <BranchForm branch={branch} title="Test" submitLabel="Save" onSubmit={onSubmit} />,
      );
    });
    await act(async () => {
      await Promise.resolve();
      container.querySelector<HTMLInputElement>('input[name="allowAfterHoursReturn"]')?.click();
    });
    await act(async () => {
      await Promise.resolve();
      container
        .querySelector('form')
        ?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ afterHoursReturnInstructions: null, openingHours: null }),
    );
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
  }
});
