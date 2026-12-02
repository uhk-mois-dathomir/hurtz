import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { validateOpeningHours } from '../../modules/branches/domain/opening-hours';
import { VehicleCategory, VehicleStatus } from '../../modules/vehicles/entities/vehicle.entity';
import { VIN_PATTERN } from '../../modules/vehicles/validation/vin';
import { DEMO_BRANCHES, DEMO_VEHICLE_IMAGES, DEMO_VEHICLES } from './demo-fleet.data';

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
      assert.deepEqual(
        branch.openingHours?.filter(({ dayOfWeek }) => dayOfWeek >= 6),
        [
          { dayOfWeek: 6, opensAt: '09:00', closesAt: '13:00' },
          { dayOfWeek: 7, opensAt: '09:00', closesAt: '13:00' },
        ],
      );
    }
  });

  it('contains 46 distinct fictional vehicles split equally between both branches', () => {
    assert.equal(DEMO_VEHICLES.length, 46);
    assert.equal(new Set(DEMO_VEHICLES.map((v) => v.id)).size, 46);
    assert.equal(new Set(DEMO_VEHICLES.map((v) => v.vin)).size, 46);
    assert.equal(new Set(DEMO_VEHICLES.map((v) => v.registrationPlate)).size, 46);

    for (const branch of Object.values(DEMO_BRANCHES)) {
      assert.equal(DEMO_VEHICLES.filter((vehicle) => vehicle.branchId === branch.id).length, 23);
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
      assert.ok(vehicle.dailyRate > 0);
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
    assert.equal(statusCounts.get(VehicleStatus.AVAILABLE), 42);
    assert.equal(statusCounts.get(VehicleStatus.MAINTENANCE), 2);
    assert.equal(statusCounts.get(VehicleStatus.INACTIVE), 2);
  });
  it('keeps expansion slots, explicit SQL prices and the four cargo vans', () => {
    const added = DEMO_VEHICLES.slice(34);
    assert.deepEqual(
      added.map((vehicle) => vehicle.dailyRate),
      [830, 1160, 1450, 2560, 830, 900, 690, 2560, 1990, 2200, 2130, 2200],
    );
    assert.deepEqual(
      added.map((vehicle) => vehicle.model),
      [
        'Clio 1.0 TCe',
        'Leaf 40 kWh',
        'Duster 1.5 dCi',
        'MX-5 2.0 Skyactiv-G',
        '500 1.2 Rockstar',
        'Jazz 1.5 e:HEV',
        'Swift 1.2 SZ-L',
        'Model 3',
        'Berlingo 1.6 BlueHDi Van',
        'Sprinter 314 CDI Van',
        'Transporter T6.1 2.0 TDI Van',
        'Transit Custom 2.0 EcoBlue Van',
      ],
    );
    assert.deepEqual(
      added.slice(8).map((vehicle) => [vehicle.category, vehicle.seats]),
      Array.from({ length: 4 }, () => [VehicleCategory.VAN, 3]),
    );
    for (const [index, vehicle] of DEMO_VEHICLES.entries()) {
      assert.equal(vehicle.id, 'c1b88374-398a-4d98-afe2-' + String(index + 1).padStart(12, '0'));
    }
    const addedIds = new Set(added.map((vehicle) => vehicle.id));
    assert.equal(DEMO_VEHICLE_IMAGES.filter((image) => addedIds.has(image.vehicleId)).length, 13);
  });

  it('uses the corrected original galleries even when migrations run before the first seed', () => {
    const correctedSlots = [
      3, 4, 5, 6, 8, 9, 10, 11, 13, 14, 15, 19, 21, 22, 23, 24, 25, 26, 27, 28, 30, 31, 32, 33,
    ];
    for (const slot of correctedSlots) {
      assert.equal(
        DEMO_VEHICLE_IMAGES.filter((image) => image.vehicleId === DEMO_VEHICLES[slot - 1]!.id)
          .length,
        1,
      );
    }
    const urlFor = (slot: number) =>
      DEMO_VEHICLE_IMAGES.find((image) => image.vehicleId === DEMO_VEHICLES[slot - 1]!.id)!.url;
    assert.match(urlFor(8), /Volkswagen_Polo_VI_Flash_Red/);
    assert.match(urlFor(30), /1X7A6120/);
    assert.match(urlFor(13), /2019_Toyota_Corolla_Hybrid_Saloon/);
    assert.match(urlFor(27), /Hyundai_Kona_Electric/);
    assert.equal(DEMO_VEHICLE_IMAGES.length, 57);
  });

  it('gives every demo vehicle credited photos that satisfy the image constraints', () => {
    const byVehicle = new Map<string, number[]>();
    for (const image of DEMO_VEHICLE_IMAGES) {
      assert.match(image.url, /^https:\/\/(?:upload|thumb)\.wikimedia\.org\/[^\s]+$/);
      assert.ok(image.url.length <= 2048);
      assert.match(image.description, /Wikimedia Commons$/);
      assert.equal(image.description.trim(), image.description);
      assert.ok(image.description.length > 0 && image.description.length <= 240);
      assert.ok(Number.isInteger(image.position) && image.position >= 0 && image.position <= 19);
      byVehicle.set(image.vehicleId, [...(byVehicle.get(image.vehicleId) ?? []), image.position]);
    }

    assert.equal(
      new Set(DEMO_VEHICLE_IMAGES.map((image) => image.url)).size,
      DEMO_VEHICLE_IMAGES.length,
    );
    assert.equal(byVehicle.size, DEMO_VEHICLES.length);
    for (const vehicle of DEMO_VEHICLES) {
      const positions = byVehicle.get(vehicle.id);
      assert.ok(positions !== undefined && positions.length >= 1);
      assert.deepEqual(
        [...positions].sort((left, right) => left - right),
        positions.map((_, index) => index),
      );
      const description = DEMO_VEHICLE_IMAGES.find(
        (image) => image.vehicleId === vehicle.id,
      )?.description;
      assert.ok(description?.startsWith(vehicle.make + ' ' + vehicle.model + ' '));
    }
  });
});
