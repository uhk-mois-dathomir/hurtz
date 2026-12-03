import { TransactionHost } from '@nestjs-cls/transactional';
import { createTestTransactionHost } from '../../../common/testing/transaction-host';
import { DriverLicenseCategory } from '../types/driver-license-category';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DataSource, EntityManager } from 'typeorm';
import { AuthService } from '../../auth/services/auth.service';
import { UserRole } from '../../auth/entities/user.entity';
import { AuditService } from '../../audit/services/audit.service';
import { CustomerProfile } from '../entities/customer-profile.entity';
import { CustomerProfilesRepository } from '../repositories/customer-profiles.repository';
import { CustomersService } from '../services/customers.service';

async function fixture(
  role: UserRole = UserRole.CUSTOMER,
): Promise<{ service: CustomersService; profile: CustomerProfile }> {
  const manager = new EntityManager(new DataSource({ type: 'postgres' }));
  const profile = Object.assign(new CustomerProfile(), {
    userId: 'customer',
    phone: '+420 777 123 456',
    dateOfBirth: '1995-05-10',
    driverLicenseNumber: 'AB123456',
    driverLicenseValidUntil: '2030-12-31',
    driverLicenseCategories: [DriverLicenseCategory.B],
    updatedAt: new Date(),
  });
  const module = await Test.createTestingModule({
    providers: [
      CustomersService,
      {
        provide: AuthService,
        useValue: { findActiveUser: async () => ({ role }) },
      },
      {
        provide: TransactionHost,
        useValue: createTestTransactionHost({
          transaction: (run: (manager: EntityManager) => Promise<unknown>) => run(manager),
        }),
      },
      {
        provide: CustomerProfilesRepository,
        useValue: {
          findByUserId: async () => profile,
          lock: async () => profile,
          save: async (value: CustomerProfile) => value,
        },
      },
      { provide: AuditService, useValue: { record: async () => undefined } },
      { provide: ConfigService, useValue: { getOrThrow: () => 'Europe/Prague' } },
    ],
  }).compile();
  return { service: module.get(CustomersService), profile };
}
describe('CustomersService', () => {
  it('normalizes driver license numbers and updates customer profile details', async () => {
    const { service, profile } = await fixture();
    await service.updateProfile('customer', {
      driverLicenseNumber: 'ab123456',
      phone: '+420 777 123 456',
    });
    assert.equal(profile.driverLicenseNumber, 'AB123456');
    await service.updateProfile('customer', { driverLicenseNumber: 'cd123456' });
    assert.equal(profile.driverLicenseNumber, 'CD123456');
  });
  it('requires a valid category B license at pickup', async () => {
    const { service, profile } = await fixture();
    const at = new Date('2026-10-10T22:30:00Z');
    profile.driverLicenseNumber = null;
    await assert.rejects(service.assertCanDrive('customer', at), ConflictException);
    profile.driverLicenseNumber = 'AB123456';
    profile.driverLicenseValidUntil = '2020-01-01';
    await assert.rejects(service.assertCanDrive('customer', at), ConflictException);
    profile.driverLicenseValidUntil = '2030-12-31';
    profile.driverLicenseCategories = [];
    await assert.rejects(service.assertCanDrive('customer', at), ConflictException);
  });
  it('requires an account, valid license and category B at pickup using the local business date', async () => {
    const { service, profile } = await fixture();
    const at = new Date('2026-10-10T22:30:00Z'); // Already October 11 in Prague.
    await assert.rejects(service.assertCanDrive(null, at), ConflictException);
    profile.driverLicenseValidUntil = '2026-10-10';
    await assert.rejects(service.assertCanDrive('customer', at), ConflictException);
    profile.driverLicenseValidUntil = '2026-10-11';
    await service.assertCanDrive('customer', at);
    profile.driverLicenseCategories = [DriverLicenseCategory.A];
    await assert.rejects(service.assertCanDrive('customer', at), ConflictException);
    profile.driverLicenseCategories = [DriverLicenseCategory.B];
  });

  it('enforces phone, minimum age 18+ and licence validity through rental end at pickup', async () => {
    const { service, profile } = await fixture();
    const startAt = new Date('2026-10-10T10:00:00Z');
    const endAt = new Date('2026-10-15T10:00:00Z');

    profile.driverLicenseValidUntil = '2026-10-14';
    await assert.rejects(service.assertCanDrive('customer', startAt, endAt), ConflictException);
    profile.driverLicenseValidUntil = '2026-10-15';
    await service.assertCanDrive('customer', startAt, endAt);

    profile.phone = null;
    await assert.rejects(service.assertCanDrive('customer', startAt, endAt), ConflictException);
    profile.phone = '+420 777 123 456';

    profile.dateOfBirth = '2010-01-01';
    await assert.rejects(service.assertCanDrive('customer', startAt, endAt), ConflictException);
    profile.dateOfBirth = '1995-05-10';
    await service.assertCanDrive('customer', startAt, endAt);
  });

  it('allows an administrator to manage their driver profile while enforcing category B pickup rules', async () => {
    const { service, profile } = await fixture(UserRole.ADMIN);
    const current = await service.getProfile('admin-user');
    assert.equal(current.driverLicenseNumber, 'AB123456');

    const updated = await service.updateProfile('admin-user', {
      phone: '+420 601 222 333',
      dateOfBirth: '1990-02-03',
      driverLicenseNumber: 'ad987654',
      driverLicenseValidUntil: '2031-06-30',
      driverLicenseCategories: [DriverLicenseCategory.B, DriverLicenseCategory.A],
    });
    assert.equal(updated.driverLicenseNumber, 'AD987654');
    assert.deepEqual(updated.driverLicenseCategories, [
      DriverLicenseCategory.A,
      DriverLicenseCategory.B,
    ]);

    const startAt = new Date('2026-10-10T10:00:00Z');
    const endAt = new Date('2026-10-12T10:00:00Z');
    assert.equal((await service.getDriverReadiness('admin-user', startAt, endAt)).isReady, true);
    await service.assertCanDrive('admin-user', startAt, endAt);

    // Administrator role must never bypass category B licence validation at pickup.
    profile.driverLicenseCategories = [DriverLicenseCategory.A];
    assert.equal((await service.getDriverReadiness('admin-user', startAt, endAt)).isReady, false);
    await assert.rejects(service.assertCanDrive('admin-user', startAt, endAt), ConflictException);
  });
});
