import { DriverLicenseCategory } from '../types/driver-license-category';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ConflictException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { DataSource, EntityManager } from 'typeorm';
import { AuthService } from '../../auth/services/auth.service';
import { UserRole } from '../../auth/entities/user.entity';
import { AuditService } from '../../audit/services/audit.service';
import { CustomerProfile } from '../entities/customer-profile.entity';
import { CustomerProfilesRepository } from '../repositories/customer-profiles.repository';
import { CustomersService } from '../services/customers.service';

async function fixture(): Promise<{ service: CustomersService; profile: CustomerProfile }> {
  const manager = new EntityManager(new DataSource({ type: 'postgres' }));
  const profile = Object.assign(new CustomerProfile(), {
    userId: 'customer',
    phone: null,
    driverLicenseNumber: 'AB123456',
    driverLicenseValidUntil: '2030-12-31',
    driverLicenseCategories: [DriverLicenseCategory.B],
    driverLicenseVerifiedAt: new Date(),
    driverLicenseVerifiedBy: 'admin',
    updatedAt: new Date(),
  });
  const module = await Test.createTestingModule({
    providers: [
      CustomersService,
      {
        provide: AuthService,
        useValue: { findActiveUser: async () => ({ role: UserRole.CUSTOMER }) },
      },
      {
        provide: DataSource,
        useValue: {
          transaction: (run: (manager: EntityManager) => Promise<unknown>) => run(manager),
        },
      },
      {
        provide: CustomerProfilesRepository,
        useValue: {
          lock: async () => profile,
          save: async (_manager: EntityManager, value: CustomerProfile) => value,
        },
      },
      { provide: AuditService, useValue: { record: async () => undefined } },
    ],
  }).compile();
  return { service: module.get(CustomersService), profile };
}
describe('CustomersService', () => {
  it('preserves verification for the same normalized license and clears it for a new license', async () => {
    const { service, profile } = await fixture();
    const original = profile.driverLicenseVerifiedAt;
    await service.updateProfile('customer', {
      driverLicenseNumber: 'ab123456',
      phone: '+420 777 123 456',
    });
    assert.equal(profile.driverLicenseVerifiedAt, original);
    await service.updateProfile('customer', { driverLicenseNumber: 'cd123456' });
    assert.equal(profile.driverLicenseNumber, 'CD123456');
    assert.equal(profile.driverLicenseVerifiedAt, null);
    assert.equal(profile.driverLicenseVerifiedBy, null);
  });
  it('requires a license number before administrator verification', async () => {
    const { service, profile } = await fixture();
    profile.driverLicenseNumber = null;
    await assert.rejects(service.verifyDriverLicense('customer', true, 'admin'), ConflictException);
  });
  it('rejects expired or category-less licenses and clears verification when details change', async () => {
    const { service, profile } = await fixture();
    await service.updateProfile('customer', { driverLicenseValidUntil: '2020-01-01' });
    assert.equal(profile.driverLicenseVerifiedAt, null);
    await assert.rejects(service.verifyDriverLicense('customer', true, 'admin'), ConflictException);
    await service.updateProfile('customer', {
      driverLicenseValidUntil: '2030-12-31',
      driverLicenseCategories: [],
    });
    await assert.rejects(service.verifyDriverLicense('customer', true, 'admin'), ConflictException);
  });
  it('requires an account, verification and category B at pickup using the local business date', async () => {
    const { service, profile } = await fixture();
    const manager = new EntityManager(new DataSource({ type: 'postgres' }));
    const at = new Date('2026-10-10T22:30:00Z'); // Already October 11 in Prague.
    await assert.rejects(service.assertCanDrive(null, manager, at), ConflictException);
    profile.driverLicenseValidUntil = '2026-10-10';
    await assert.rejects(service.assertCanDrive('customer', manager, at), ConflictException);
    profile.driverLicenseValidUntil = '2026-10-11';
    await service.assertCanDrive('customer', manager, at);
    profile.driverLicenseCategories = [DriverLicenseCategory.A];
    await assert.rejects(service.assertCanDrive('customer', manager, at), ConflictException);
    profile.driverLicenseCategories = [DriverLicenseCategory.B];
    profile.driverLicenseVerifiedAt = null;
    await assert.rejects(service.assertCanDrive('customer', manager, at), ConflictException);
  });
});
