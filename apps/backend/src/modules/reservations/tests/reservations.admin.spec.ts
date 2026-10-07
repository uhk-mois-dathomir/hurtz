import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';

import {
  FuelType,
  Transmission,
  VehicleCategory,
  VehicleStatus,
} from '../../vehicles/entities/vehicle.entity';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { ReservationStatus } from '../entities/reservation.entity';
import { ReservationsRepository } from '../repositories/reservations.repository';
import { ReservationsService } from '../services/reservations.service';

const vehicle = {
  id: '11111111-1111-4111-8111-111111111111',
  make: 'Skoda',
  model: 'Octavia',
  category: VehicleCategory.COMPACT,
  transmission: Transmission.AUTOMATIC,
  fuelType: FuelType.DIESEL,
  seats: 5,
  dailyRate: 1290,
  status: VehicleStatus.AVAILABLE,
  odometerKm: 10_000,
  branchName: 'Hradec Kralove',
  latitude: 50.2,
  longitude: 15.8,
};

describe('ReservationsService admin operations', () => {
  it('completes a confirmed reservation after pick-up time', async () => {
    const reservation = {
      id: '33333333-3333-4333-8333-333333333333',
      vehicleId: vehicle.id,
      vehicle,
      customerName: 'Dominik',
      customerEmail: 'dominik@example.com',
      startAt: new Date(Date.now() - 60_000),
      endAt: new Date(Date.now() + 86_400_000),
      totalPrice: 2580,
      status: ReservationStatus.CONFIRMED,
      pickupAt: null,
      pickupOdometerKm: null,
      returnAt: null,
      returnOdometerKm: null,
      createdAt: new Date(),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        ReservationsService,
        { provide: DataSource, useValue: {} },
        { provide: VehiclesService, useValue: {} },
        {
          provide: ReservationsRepository,
          useValue: {
            findById: async () => reservation,
            save: async () => reservation,
          },
        },
      ],
    }).compile();

    const service = moduleRef.get(ReservationsService);
    const result = await service.completeForAdmin(reservation.id);

    assert.equal(result.status, ReservationStatus.COMPLETED);
  });

  it('rejects completion before pick-up time', async () => {
    const reservation = {
      id: '44444444-4444-4444-8444-444444444444',
      vehicleId: vehicle.id,
      vehicle,
      customerName: 'Dominik',
      customerEmail: 'dominik@example.com',
      startAt: new Date(Date.now() + 86_400_000),
      endAt: new Date(Date.now() + 2 * 86_400_000),
      totalPrice: 2580,
      status: ReservationStatus.CONFIRMED,
      pickupAt: null,
      pickupOdometerKm: null,
      returnAt: null,
      returnOdometerKm: null,
      createdAt: new Date(),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        ReservationsService,
        { provide: DataSource, useValue: {} },
        { provide: VehiclesService, useValue: {} },
        {
          provide: ReservationsRepository,
          useValue: {
            findById: async () => reservation,
          },
        },
      ],
    }).compile();

    const service = moduleRef.get(ReservationsService);

    await assert.rejects(
      () => service.completeForAdmin(reservation.id),
      ConflictException,
    );
  });
});
