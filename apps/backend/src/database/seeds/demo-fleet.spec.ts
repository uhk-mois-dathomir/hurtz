import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { validateOpeningHours } from '../../modules/branches/domain/opening-hours';
import { VehicleCategory, VehicleStatus } from '../../modules/vehicles/entities/vehicle.entity';
import { VIN_PATTERN } from '../../modules/vehicles/validation/vin';
import { DEMO_BRANCHES, DEMO_VEHICLES } from './demo-fleet.data';

describe('demo fleet seed fixtures', () => {
  it('defines exactly two active Hradec Králové branches with valid opening hours', () => {
    const branches = Object.values(DEMO_BRANCHES);
    assert.equal(branches.length, 2);
    assert.deepEqual(branches.map((branch) => branch.name).sort(), [
      'Hurtz – Kukleny',
      'Hurtz – Moravské Předměstí',
    ]);
    for (const branch of branches) {
      assert.equal(branch.isActive, true);
      assert.equal(branch.timeZone, 'Europe/Prague');
      assert.match(branch.address ?? '', /Hradec Králové/);
      assert.ok(branch.latitude !== null && branch.longitude !== null);
      validateOpeningHours(branch.openingHours);
    }
  });

  it('contains 34 distinct fictional vehicles split equally between both branches', () => {
    assert.equal(DEMO_VEHICLES.length, 34);
    assert.equal(new Set(DEMO_VEHICLES.map((v) => v.id)).size, 34);
    assert.equal(new Set(DEMO_VEHICLES.map((v) => v.vin)).size, 34);
    assert.equal(new Set(DEMO_VEHICLES.map((v) => v.registrationPlate)).size, 34);

    for (const branch of Object.values(DEMO_BRANCHES)) {
      assert.equal(DEMO_VEHICLES.filter((vehicle) => vehicle.branchId === branch.id).length, 17);
    }
  });

  it('honours vehicle schema and pricing rules without inventing rented cars', () => {
    const validCategories = new Set(Object.values(VehicleCategory));
    const statusCounts = new Map<VehicleStatus, number>();

    for (const vehicle of DEMO_VEHICLES) {
      assert.match(vehicle.vin ?? '', VIN_PATTERN);
      assert.match(vehicle.registrationPlate, /^1H0 [0-9]{4}$/);
      assert.equal(vehicle.currency, 'CZK');
      assert.ok(validCategories.has(vehicle.category));
      assert.ok(vehicle.seats >= 1 && vehicle.seats <= 20);
      assert.ok(vehicle.dailyRate > 0 && vehicle.depositAmount >= 0);
      assert.ok(
        vehicle.includedKmPerDay === null ||
          (vehicle.includedKmPerDay >= 0 && vehicle.includedKmPerDay <= 1_000_000),
      );
      assert.ok(vehicle.extraKmRate >= 0 && vehicle.lateReturnHourlyRate >= 0);
      assert.ok(Number.isInteger(vehicle.odometerKm) && vehicle.odometerKm >= 0);
      assert.equal(vehicle.isActive, vehicle.status !== VehicleStatus.INACTIVE);
      assert.notEqual(vehicle.status, VehicleStatus.RENTED);
      const branch = Object.values(DEMO_BRANCHES).find((item) => item.id === vehicle.branchId);
      assert.ok(branch !== undefined);
      assert.equal(vehicle.branchName, branch.name);
      assert.equal(vehicle.latitude, branch.latitude);
      assert.equal(vehicle.longitude, branch.longitude);
      statusCounts.set(vehicle.status, (statusCounts.get(vehicle.status) ?? 0) + 1);
    }
    assert.equal(statusCounts.get(VehicleStatus.AVAILABLE), 30);
    assert.equal(statusCounts.get(VehicleStatus.MAINTENANCE), 2);
    assert.equal(statusCounts.get(VehicleStatus.INACTIVE), 2);
  });
});
