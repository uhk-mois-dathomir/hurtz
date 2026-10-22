import { Transactional } from '@nestjs-cls/transactional';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';

import { ConfigService } from '@nestjs/config';
import { getLocalDate } from '../../../common/time/time-zone';
import { DriverLicenseCategory } from '../types/driver-license-category';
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
    private readonly audit: AuditService,
    @Optional() private readonly config?: ConfigService,
  ) {}
  async assertCanDrive(userId: string | null, at: Date): Promise<void> {
    if (userId === null)
      throw new ConflictException({
        message: 'A customer account with valid driver-license details is required',
        code: 'CUSTOMER_ACCOUNT_REQUIRED_FOR_PICKUP',
      });
    await this.requireCustomer(userId);
    const profile = await this.profiles.lock(userId);
    const localDate = getLocalDate(
      at,
      this.config?.get<string>('BUSINESS_TIME_ZONE') ?? 'Europe/Prague',
    );
    if (
      !profile.driverLicenseNumber ||
      profile.driverLicenseValidUntil === null ||
      profile.driverLicenseValidUntil < localDate ||
      !profile.driverLicenseCategories.includes(DriverLicenseCategory.B)
    ) {
      throw new ConflictException({
        message: 'Pickup requires a valid category B driving licence.',
        code: 'CUSTOMER_LICENCE_REQUIRED',
      });
    }
  }
  private async requireCustomer(userId: string): Promise<void> {
    const user = await this.auth.findActiveUser(userId);
    if (user === null || user.role !== UserRole.CUSTOMER)
      throw new NotFoundException({ message: 'Customer not found', code: 'CUSTOMER_NOT_FOUND' });
  }
  async getProfile(userId: string): Promise<CustomerProfileResponseDto> {
    await this.requireCustomer(userId);
    return CustomerProfileResponseDto.fromProfile(userId, await this.profiles.findByUserId(userId));
  }
  async updateProfile(
    userId: string,
    input: UpdateCustomerProfileDto,
    source: AuditSource = AuditSource.REST,
  ): Promise<CustomerProfileResponseDto> {
    await this.requireCustomer(userId);
    return this.saveProfile(userId, input, source);
  }

  @Transactional()
  private async saveProfile(
    userId: string,
    input: UpdateCustomerProfileDto,
    source: AuditSource = AuditSource.REST,
  ): Promise<CustomerProfileResponseDto> {
    const profile = await this.profiles.lock(userId);
    if (input.dateOfBirth !== undefined) {
      if (input.dateOfBirth !== null && input.dateOfBirth > getLocalDate(new Date(), 'UTC')) {
        throw new BadRequestException({
          message: 'Date of birth cannot be in the future.',
          code: 'CUSTOMER_BIRTH_DATE_FUTURE',
        });
      }
      profile.dateOfBirth = input.dateOfBirth;
    }
    if (input.driverLicenseValidUntil !== undefined)
      profile.driverLicenseValidUntil = input.driverLicenseValidUntil;
    if (input.driverLicenseCategories !== undefined)
      profile.driverLicenseCategories = [...input.driverLicenseCategories].sort();
    if (input.phone !== undefined) profile.phone = input.phone?.trim() ?? null;
    if (input.driverLicenseNumber !== undefined) {
      const license = input.driverLicenseNumber?.trim().toUpperCase() ?? null;
      profile.driverLicenseNumber = license;
    }
    if (input.driverLicenseNumber === null) {
      profile.driverLicenseValidUntil = null;
      profile.driverLicenseCategories = [];
    }
    if (
      profile.driverLicenseNumber === null &&
      (profile.driverLicenseValidUntil !== null || profile.driverLicenseCategories.length > 0)
    ) {
      throw new BadRequestException({
        message: 'Enter a licence number before adding expiry or categories.',
        code: 'CUSTOMER_LICENCE_NUMBER_REQUIRED',
      });
    }
    profile.updatedAt = new Date();
    const saved = await this.profiles.save(profile);
    await this.audit.record({
      actorUserId: userId,
      source,
      action: 'update_customer_profile',
      entityType: 'customer_profile',
      entityId: userId,
      metadata: { changedFields: Object.keys(input) },
    });
    return CustomerProfileResponseDto.fromProfile(userId, saved);
  }
}
