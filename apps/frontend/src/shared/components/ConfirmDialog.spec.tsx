// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

import { ConfirmDialog } from './ConfirmDialog';
import { setLanguage } from '../i18n/language-store';

afterEach(() => {
  setLanguage('cs');
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function renderDialog(onConfirm: () => void, onCancel: () => void) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(() => {
    root.render(
      <ConfirmDialog
        title="Remove this photo?"
        subject="Front view"
        description="The photo disappears from the public gallery of this car. Adding it back means entering its address again."
        confirmLabel="Remove photo"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    return Promise.resolve();
  });
  return { container, root };
}

it('translates the question, focuses the confirming action and cancels on Escape', async () => {
  setLanguage('cs');
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const { container, root } = await renderDialog(onConfirm, onCancel);

  try {
    expect(container.textContent).toContain('Odstranit tuto fotografii?');
    // The subject is data, never a translation key.
    expect(container.textContent).toContain('Front view');
    expect(container.textContent).toContain('Ponechat bez změny');

    const confirmButton = container.querySelector('.button-primary');
    expect(document.activeElement).toBe(confirmButton);

    await act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      return Promise.resolve();
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
    container.remove();
  }
});
