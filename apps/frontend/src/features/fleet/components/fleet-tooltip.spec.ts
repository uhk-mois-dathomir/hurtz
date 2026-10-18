// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';

import { createFleetTooltip } from './fleet-tooltip';

describe('fleet map tooltip', () => {
  it('renders stored HTML payloads as text without creating executable elements', () => {
    const make = '<img src=x onerror="alert(1)">';
    const model = '<svg onload="alert(2)"></svg>';
    const tooltip = createFleetTooltip({ make, model, odometerKm: 12000, status: 'AVAILABLE' });
    expect(tooltip.firstElementChild?.textContent).toBe(`${make} ${model}`);
    expect(tooltip.querySelector('img, svg, script')).toBeNull();
    expect(tooltip.lastElementChild?.textContent).toBe(
      `${(12000).toLocaleString('cs-CZ')} km · AVAILABLE`,
    );
  });
});
