// @vitest-environment happy-dom

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';

import { useLanguage } from './language';
import { currentLanguage, setLanguage } from './language-store';
import { formatDateTime } from '../utils/date';
import { formatMoney } from '../utils/money';

afterEach(() => {
  setLanguage('cs');
  vi.unstubAllGlobals();
});

it('updates text, dates, amounts and the OAuth language together on the first render', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setLanguage('cs');
  const date = '2026-11-01T10:00:00Z';
  function Example() {
    const { t } = useLanguage();
    return (
      <p>
        {t('cars')} | {formatDateTime(date)} | {formatMoney(1234.5, 'CZK')}
      </p>
    );
  }
  const container = document.createElement('div');
  const root = createRoot(container);
  try {
    await act(() => {
      root.render(<Example />);
      return Promise.resolve();
    });
    expect(container.textContent).toContain('Auta');
    await act(() => {
      setLanguage('en');
      return Promise.resolve();
    });
    expect(container.textContent).toBe(
      `Cars | ${new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(date))} | ${new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'CZK', minimumFractionDigits: 2 }).format(1234.5)}`,
    );
    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe('HURTZ · Car rental');
    expect(localStorage.getItem('hurtz-language')).toBe('en');
    expect(document.cookie).toContain('hurtz-language=en');
  } finally {
    await act(() => {
      root.unmount();
      return Promise.resolve();
    });
  }
});

it('still switches language when storage is unavailable', () => {
  vi.stubGlobal('localStorage', {
    setItem: () => {
      throw new Error('Disabled');
    },
  });
  expect(() => {
    setLanguage('en');
  }).not.toThrow();
  expect(currentLanguage()).toBe('en');
});
