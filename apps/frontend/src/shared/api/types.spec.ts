import { describe, expect, it } from 'vitest';

import { vehicleSchema } from './types';

describe('vehicleSchema', () => {
  it('rejects invalid vehicle data at the HTTP boundary', () => {
    const result = vehicleSchema.safeParse({
      id: 'not-a-uuid',
      make: 'Skoda',
      model: 'Octavia',
      category: 'COMPACT',
      transmission: 'AUTOMATIC',
      fuelType: 'DIESEL',
      seats: 5,
      dailyRate: -1,
      status: 'AVAILABLE',
      odometerKm: 10_000,
      branchName: 'Hradec Kralove',
      latitude: null,
      longitude: null,
    });

    expect(result.success).toBe(false);
  });
});
