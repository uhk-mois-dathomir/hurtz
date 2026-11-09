import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

import { CreateFleetVehicleDto } from '../dto/create-fleet-vehicle.dto';
import { UpdateFleetVehicleDto } from '../dto/update-fleet-vehicle.dto';
import { FleetVehicleResponseDto } from '../../vehicles/dto/fleet-vehicle-response.dto';
import { PublicVehicleResponseDto } from '../../vehicles/dto/public-vehicle-response.dto';
import { Vehicle } from '../../vehicles/entities/vehicle.entity';

describe('fleet VIN validation and serialization', () => {
  it('requires VIN when creating a vehicle', async () => {
    const input = plainToInstance(CreateFleetVehicleDto, {});
    const errors = await validate(input);
    assert.ok(errors.some((error) => error.property === 'vin'));
  });

  it('accepts lowercase VIN and normalizes it to uppercase', async () => {
    const input = plainToInstance(UpdateFleetVehicleDto, {
      vin: '  tmbjg7ne7l0123456 ',
    });
    const errors = await validate(input);
    assert.equal(
      errors.find((error) => error.property === 'vin'),
      undefined,
    );
    assert.equal(input.vin, 'TMBJG7NE7L0123456');
  });

  it('rejects invalid length, invalid characters and explicit null', async () => {
    for (const vin of ['123', 'TMBIG7NE7L0123456', 'TMBJG7NE7O0123456', null]) {
      const input = plainToInstance(UpdateFleetVehicleDto, { vin });
      const errors = await validate(input);
      assert.ok(
        errors.some((error) => error.property === 'vin'),
        String(vin),
      );
    }
  });

  it('allows updates that do not change VIN', async () => {
    const errors = await validate(plainToInstance(UpdateFleetVehicleDto, {}));
    assert.equal(
      errors.find((error) => error.property === 'vin'),
      undefined,
    );
  });

  it('validates shared PATCH fields without assigning create defaults', async () => {
    const input = plainToInstance(UpdateFleetVehicleDto, { seats: '5', latitude: null });
    assert.deepEqual(await validate(input, { whitelist: true, forbidNonWhitelisted: true }), []);
    assert.equal(input.seats, 5);
    assert.equal(input.latitude, null);
    assert.equal(input.status, undefined);
    assert.equal('currency' in input, false);

    const invalid = plainToInstance(UpdateFleetVehicleDto, { seats: 0, currency: 'CZK' });
    const errors = await validate(invalid, { whitelist: true, forbidNonWhitelisted: true });
    assert.deepEqual(errors.map(({ property }) => property).sort(), ['currency', 'seats']);
  });

  it('exposes VIN to fleet admins only, not the public vehicle DTO', () => {
    const vehicle = Object.assign(new Vehicle(), {
      id: '11111111-1111-4111-8111-111111111111',
      make: 'Skoda',
      model: 'Octavia',
      registrationPlate: '123AB',
      vin: 'TMBJG7NE7L0123456',
      status: 'AVAILABLE',
      isActive: true,
      odometerKm: 500,
      branchName: 'Praha',
      category: 'COMPACT',
      transmission: 'MANUAL',
      fuelType: 'PETROL',
      seats: 5,
      currency: 'CZK',
      dailyRate: 1000,
      latitude: null,
      longitude: null,
    });
    assert.equal(FleetVehicleResponseDto.fromEntity(vehicle).vin, vehicle.vin);
    assert.equal('vin' in PublicVehicleResponseDto.fromEntity(vehicle), false);
  });
});
