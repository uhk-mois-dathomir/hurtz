import { VehicleBlocksService } from '../../reservations/services/vehicle-blocks.service';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Test } from '@nestjs/testing';

import { ReservationsService } from '../../reservations/services/reservations.service';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { AdminService } from '../services/admin.service';

describe('AdminService', () => {
  it('combines fleet and reservation metrics without loading entity lists', async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        AdminService,
        { provide: VehicleBlocksService, useValue: { getUpcoming: async () => [] } },
        {
          provide: VehiclesService,
          useValue: {
            getFleetStats: async () => ({
              totalVehicles: 12,
              availableVehicles: 7,
              rentedVehicles: 2,
              maintenanceVehicles: 2,
              inactiveVehicles: 1,
            }),
          },
        },
        {
          provide: ReservationsService,
          useValue: {
            getUpcomingReturns: async () => [],
            getAdminStats: async () => ({
              totalReservations: 20,
              activeReservations: 5,
              todayPickups: 2,
              bookedRevenue: 42500,
              bookedRevenueByCurrency: [{ currency: 'CZK', amount: 42500 }],
            }),
          },
        },
      ],
    }).compile();

    const service = moduleRef.get(AdminService);
    const result = await service.getDashboard();

    assert.equal(result.totalVehicles, 12);
    assert.equal(result.activeReservations, 5);
    assert.equal(result.todayPickups, 2);
    assert.equal(result.bookedRevenue, 42500);
    assert.deepEqual(result.bookedRevenueByCurrency, [{ currency: 'CZK', amount: 42500 }]);
  });
});
