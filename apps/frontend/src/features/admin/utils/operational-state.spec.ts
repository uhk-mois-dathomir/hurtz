import { describe, expect, it } from 'vitest';

import { getOperationalState } from './operational-state';

const NOW = Date.parse('2026-12-01T12:00:00Z');
const OPEN = {
  status: 'CONFIRMED',
  pickupAt: null,
  returnAt: null,
  endAt: '2026-12-02T12:00:00Z',
  afterHoursReturnReportedAt: null,
} as const;

describe('operational state', () => {
  it('follows a booking from pick-up to an overdue or reported return', () => {
    expect(getOperationalState(OPEN, NOW)).toBe('AWAITING_PICKUP');
    const pickedUp = { ...OPEN, pickupAt: '2026-11-30T12:00:00Z' };
    expect(getOperationalState(pickedUp, NOW)).toBe('ON_RENTAL');
    expect(getOperationalState({ ...pickedUp, endAt: '2026-12-01T11:00:00Z' }, NOW)).toBe(
      'OVERDUE',
    );
    expect(
      getOperationalState({ ...pickedUp, afterHoursReturnReportedAt: '2026-12-01T06:00:00Z' }, NOW),
    ).toBe('AWAITING_INSPECTION');
  });

  it('treats returned and cancelled bookings as closed', () => {
    expect(getOperationalState({ ...OPEN, status: 'CANCELLED' }, NOW)).toBe('CLOSED');
    expect(
      getOperationalState(
        {
          ...OPEN,
          status: 'COMPLETED',
          pickupAt: '2026-11-30T12:00:00Z',
          returnAt: NOW.toString(),
        },
        NOW,
      ),
    ).toBe('CLOSED');
  });
});
