import { VehicleBlocksService } from '../../reservations/services/vehicle-blocks.service';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Test } from '@nestjs/testing';

import { AuditService } from '../../audit/services/audit.service';
import { AccountStatus, UserRole } from '../../auth/entities/user.entity';
import { AuthService } from '../../auth/services/auth.service';
import { CustomersService } from '../../customers/services/customers.service';
import { ReservationsService } from '../../reservations/services/reservations.service';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { AdminService } from '../services/admin.service';

const NOW = new Date('2026-12-01T10:00:00Z');

async function directoryFixture(): Promise<AdminService> {
  const accounts = [
    {
      id: 'a',
      fullName: 'Jan Novák',
      email: 'jan@example.com',
      role: UserRole.CUSTOMER,
      isActive: true,
      accountStatus: AccountStatus.ENABLED,
      createdAt: NOW,
    },
    {
      id: 'b',
      fullName: 'Lucie Dvořáková',
      email: 'lucie@example.com',
      role: UserRole.CUSTOMER,
      isActive: true,
      accountStatus: AccountStatus.PENDING,
      createdAt: NOW,
    },
    {
      id: 'c',
      fullName: 'Správce Flotily',
      email: 'admin@example.com',
      role: UserRole.ADMIN,
      isActive: true,
      accountStatus: AccountStatus.ENABLED,
      createdAt: NOW,
    },
  ];
  const moduleRef = await Test.createTestingModule({
    providers: [
      AdminService,
      { provide: VehicleBlocksService, useValue: {} },
      { provide: VehiclesService, useValue: {} },
      { provide: AuditService, useValue: { record: async () => undefined } },
      {
        provide: AuthService,
        useValue: {
          findCustomerAccounts: async () => accounts,
          countCustomerAccounts: async () => accounts.length,
          findCustomerAccount: async (id: string) =>
            accounts.find((account) => account.id === id) ?? null,
        },
      },
      {
        provide: CustomersService,
        useValue: {
          findUserIdsByPhone: async () => [],
          getProfileSummaries: async (ids: readonly string[]) =>
            new Map(
              ids.map((id) => [
                id,
                {
                  profile: {
                    userId: id,
                    phone: id === 'a' ? '+420 777 123 456' : null,
                    dateOfBirth: null,
                    driverLicenseNumber: null,
                    driverLicenseValidUntil: null,
                    driverLicenseCategories: [],
                  },
                  readiness: { isReady: id === 'a', checks: [] },
                },
              ]),
            ),
        },
      },
      {
        provide: ReservationsService,
        useValue: {
          summarizeCustomers: async () => [
            { customerUserId: 'a', reservationCount: 4, unpaidCount: 1, lastReservationAt: NOW },
          ],
        },
      },
    ],
  }).compile();
  return moduleRef.get(AdminService);
}

describe('AdminService', () => {
  it('lists customers and administrators with roles, profile completeness and booking counters in one batch', async () => {
    const service = await directoryFixture();
    const page = await service.listCustomers({ page: 1, limit: 25, includeTotal: true });
    assert.equal(page.total, 3);
    assert.deepEqual(
      page.items.map((item) => [
        item.userId,
        item.role,
        item.reservationCount,
        item.unpaidCount,
        item.isProfileComplete,
      ]),
      [
        ['a', UserRole.CUSTOMER, 4, 1, true],
        ['b', UserRole.CUSTOMER, 0, 0, false],
        ['c', UserRole.ADMIN, 0, 0, false],
      ],
    );
    assert.equal((await service.getCustomer('c')).role, UserRole.ADMIN);
  });

  it('rejects an unknown customer account', async () => {
    const service = await directoryFixture();
    await assert.rejects(service.getCustomer('missing'), /Customer not found/);
    assert.equal((await service.getCustomer('a')).phone, '+420 777 123 456');
  });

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
        { provide: AuthService, useValue: {} },
        { provide: CustomersService, useValue: {} },
        { provide: AuditService, useValue: { record: async () => undefined } },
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
