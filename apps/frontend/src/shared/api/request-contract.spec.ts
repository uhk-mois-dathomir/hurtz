import { describe, expect, it } from 'vitest';

import {
  BranchesControllerCreateBody,
  BranchesControllerUpdateBody,
  FleetControllerCreateBody,
  FleetControllerUpdateBody,
  ReservationsControllerGetForAdminResponse,
} from './generated/hurtz.zod';

/**
 * Request bodies used to be published without their `@ApiProperty` metadata, so
 * the generated schemas silently dropped most fields and the forms built on them
 * could not know what the backend requires. These cases pin the shape down.
 */
const newVehicle = {
  make: 'Skoda',
  model: 'Octavia',
  registrationPlate: '1AB 2345',
  vin: 'TMBJG7NE7L0123456',
  category: 'COMPACT',
  transmission: 'AUTOMATIC',
  fuelType: 'DIESEL',
  seats: 5,
  dailyRate: 1290,
  currency: 'CZK',
  status: 'AVAILABLE',
  odometerKm: 12_500,
  branchName: 'Hradec Kralove',
};

describe('FleetControllerCreateBody', () => {
  it('accepts a complete vehicle', () => {
    expect(FleetControllerCreateBody.safeParse(newVehicle).success).toBe(true);
  });

  it('requires a VIN, which the backend validates on every new vehicle', () => {
    const { vin, ...withoutVin } = newVehicle;
    expect(vin).toBeDefined();
    expect(FleetControllerCreateBody.safeParse(withoutVin).success).toBe(false);
  });

  it('does not allow RENTED, which only the pick-up workflow may set', () => {
    expect(FleetControllerCreateBody.safeParse({ ...newVehicle, status: 'RENTED' }).success).toBe(
      false,
    );
  });
});

describe('FleetControllerUpdateBody', () => {
  it('accepts a partial edit covering the operational fields', () => {
    const result = FleetControllerUpdateBody.safeParse({
      registrationPlate: '2CD 3456',
      vin: 'TMBJG7NE7L0123456',
      dailyRate: 1500,
      branchName: 'Praha',
      status: 'MAINTENANCE',
    });

    expect(result.success).toBe(true);
  });

  it('rejects RENTED just like creation does', () => {
    expect(FleetControllerUpdateBody.safeParse({ status: 'RENTED' }).success).toBe(false);
  });
});

describe('branch request bodies', () => {
  it('carry the name, address and coordinates the administration edits', () => {
    const result = BranchesControllerCreateBody.safeParse({
      name: 'Praha',
      address: 'Wilsonova 300/8',
      latitude: 50.0832,
      longitude: 14.4356,
      timeZone: 'Europe/Prague',
      openingHours: [{ dayOfWeek: 1, opensAt: '08:00', closesAt: '18:00' }],
    });

    expect(result.success).toBe(true);
  });

  it('allow deactivating a branch and clearing its opening hours', () => {
    const result = BranchesControllerUpdateBody.safeParse({ isActive: false, openingHours: null });

    expect(result.success).toBe(true);
  });

  it('reject an out-of-range latitude', () => {
    expect(BranchesControllerCreateBody.safeParse({ name: 'Praha', latitude: 120 }).success).toBe(
      false,
    );
  });
});

describe('ReservationsControllerGetForAdminResponse', () => {
  it('carries the owning account so the profile is reachable before pick-up', () => {
    expect(ReservationsControllerGetForAdminResponse.shape.customerUserId).toBeDefined();
  });
});
