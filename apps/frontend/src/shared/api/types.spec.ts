import { describe, expect, it } from 'vitest';

import {
  availabilityPageSchema,
  branchSchema,
  reservationQuoteSchema,
  vehicleSchema,
} from './types';

const vehicle = {
  id: '11111111-1111-4111-8111-111111111111',
  make: 'Skoda',
  model: 'Octavia',
  category: 'COMPACT',
  transmission: 'AUTOMATIC',
  fuelType: 'DIESEL',
  seats: 5,
  dailyRate: 990,
  currency: 'CZK',
  branchName: 'Hradec Kralove',
};

/** Catalog rows carry the first photo; a car without photos still reports the field. */
const listedVehicle = {
  ...vehicle,
  thumbnail: { url: 'https://example.invalid/octavia.jpg', description: 'Skoda Octavia – front' },
};

describe('vehicleSchema', () => {
  it('accepts the contract shape of a public vehicle', () => {
    expect(vehicleSchema.safeParse(vehicle).success).toBe(true);
  });

  it('rejects an unknown vehicle category', () => {
    expect(vehicleSchema.safeParse({ ...vehicle, category: 'SPACESHIP' }).success).toBe(false);
  });
});

describe('availabilityPageSchema', () => {
  it('accepts the paginated envelope every list endpoint returns', () => {
    const result = availabilityPageSchema.safeParse({
      items: [listedVehicle, { ...vehicle, thumbnail: null }],
      page: 1,
      limit: 20,
      total: 30,
      hasMore: true,
    });

    expect(result.success).toBe(true);
  });

  it('accepts navigation without an exact total', () => {
    expect(
      availabilityPageSchema.safeParse({
        items: [listedVehicle],
        page: 1,
        limit: 1,
        total: null,
        hasMore: true,
      }).success,
    ).toBe(true);
  });

  it('rejects a bare array so a list endpoint cannot be read as one', () => {
    expect(availabilityPageSchema.safeParse([listedVehicle]).success).toBe(false);
  });

  it('rejects a page that is missing its total', () => {
    expect(
      availabilityPageSchema.safeParse({ items: [listedVehicle], page: 1, limit: 20 }).success,
    ).toBe(false);
  });
});

describe('branchSchema', () => {
  it('accepts opening hours expressed as ISO weekdays', () => {
    const result = branchSchema.safeParse({
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Hurtz – Kukleny',
      address: 'Kuklenska 1',
      latitude: 50.2,
      longitude: 15.8,
      isActive: true,
      timeZone: 'Europe/Prague',
      afterHoursReturnInstructions: null,
      openingHours: [{ dayOfWeek: 7, opensAt: '08:00', closesAt: '24:00' }],
    });

    expect(result.success).toBe(true);
  });

  it('rejects a weekday outside the ISO range', () => {
    const result = branchSchema.safeParse({
      id: '22222222-2222-4222-8222-222222222222',
      name: 'Hurtz – Kukleny',
      address: null,
      latitude: null,
      longitude: null,
      isActive: true,
      timeZone: 'Europe/Prague',
      afterHoursReturnInstructions: null,
      openingHours: [{ dayOfWeek: 0, opensAt: '08:00', closesAt: '18:00' }],
    });

    expect(result.success).toBe(false);
  });
});

describe('reservationQuoteSchema', () => {
  const quote = {
    vehicle,
    startAt: '2026-11-02T08:00:00.000Z',
    endAt: '2026-11-05T08:00:00.000Z',
    dailyRate: 990,
    rentalDays: 3,
    currency: 'CZK',
    totalPrice: 2970,
    pickupBranchId: '22222222-2222-4222-8222-222222222222',
    returnBranchId: '22222222-2222-4222-8222-222222222222',
    pickupBranchName: 'Hurtz – Kukleny',
    returnBranchName: 'Hurtz – Kukleny',
    fingerprint: 'a'.repeat(64),
  };

  it('accepts a quote carrying the fingerprint required to confirm a booking', () => {
    expect(reservationQuoteSchema.safeParse(quote).success).toBe(true);
  });

  it('rejects a quote whose fingerprint is missing', () => {
    const withoutFingerprint: Record<string, unknown> = { ...quote };
    delete withoutFingerprint.fingerprint;

    expect(reservationQuoteSchema.safeParse(withoutFingerprint).success).toBe(false);
  });
});
