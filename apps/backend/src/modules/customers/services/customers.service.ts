import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuthService } from '../../auth/services/auth.service';
import { UserRole } from '../../auth/entities/user.entity';
import { AuditService } from '../../audit/services/audit.service';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { CustomerProfilesRepository } from '../repositories/customer-profiles.repository';
import { CustomerProfileResponseDto } from '../dto/customer-profile-response.dto';
import { UpdateCustomerProfileDto } from '../dto/update-customer-profile.dto';

@Injectable()
export class CustomersService {
  constructor(
    private readonly profiles: CustomerProfilesRepository,
    private readonly auth: AuthService,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}
  private async requireCustomer(userId: string): Promise<void> {
    const user = await this.auth.findActiveUser(userId);
    if (user === null || user.role !== UserRole.CUSTOMER)
      throw new NotFoundException('Customer not found');
  }
  async getProfile(userId: string): Promise<CustomerProfileResponseDto> {
    await this.requireCustomer(userId);
    return CustomerProfileResponseDto.fromProfile(userId, await this.profiles.findByUserId(userId));
  }
  async updateProfile(
    userId: string,
    input: UpdateCustomerProfileDto,
  ): Promise<CustomerProfileResponseDto> {
    await this.requireCustomer(userId);
    return this.dataSource.transaction(async (manager) => {
      const profile = await this.profiles.lock(manager, userId);
      if (input.phone !== undefined) profile.phone = input.phone?.trim() ?? null;
      if (input.driverLicenseNumber !== undefined) {
        const license = input.driverLicenseNumber?.trim().toUpperCase() ?? null;
        if (license !== profile.driverLicenseNumber) {
          profile.driverLicenseVerifiedAt = null;
          profile.driverLicenseVerifiedBy = null;
        }
        profile.driverLicenseNumber = license;
      }
      profile.updatedAt = new Date();
      const saved = await this.profiles.save(manager, profile);
      await this.audit.record(
        {
          actorUserId: userId,
          source: AuditSource.REST,
          action: 'update_customer_profile',
          entityType: 'customer_profile',
          entityId: userId,
          metadata: { changedFields: Object.keys(input) },
        },
        manager,
      );
      return CustomerProfileResponseDto.fromProfile(userId, saved);
    });
  }
  async verifyDriverLicense(
    userId: string,
    verified: boolean,
    actorUserId: string,
  ): Promise<CustomerProfileResponseDto> {
    await this.requireCustomer(userId);
    return this.dataSource.transaction(async (manager) => {
      const profile = await this.profiles.lock(manager, userId);
      if (verified && !profile.driverLicenseNumber)
        throw new ConflictException('Driver license number is required before verification');
      profile.driverLicenseVerifiedAt = verified ? new Date() : null;
      profile.driverLicenseVerifiedBy = verified ? actorUserId : null;
      profile.updatedAt = new Date();
      const saved = await this.profiles.save(manager, profile);
      await this.audit.record(
        {
          actorUserId,
          source: AuditSource.REST,
          action: 'verify_driver_license',
          entityType: 'customer_profile',
          entityId: userId,
          metadata: { verified },
        },
        manager,
      );
      return CustomerProfileResponseDto.fromProfile(userId, saved);
    });
  }
}
