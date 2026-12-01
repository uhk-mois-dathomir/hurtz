import { Transactional } from '@nestjs-cls/transactional';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { getBusinessTimeZone, getLocalDate } from '../../../common/time/time-zone';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { UserRole } from '../../auth/entities/user.entity';
import { AuthService } from '../../auth/services/auth.service';
import {
  DriverReadinessCheck,
  DriverReadinessResult,
  evaluateDriverReadiness,
  type DriverReadiness,
} from '../domain/driver-readiness';
import { CustomerProfileResponseDto } from '../dto/customer-profile-response.dto';
import { UpdateCustomerProfileDto } from '../dto/update-customer-profile.dto';
import type { CustomerProfile } from '../entities/customer-profile.entity';
import { CustomerProfilesRepository } from '../repositories/customer-profiles.repository';

@Injectable()
export class CustomersService {
  constructor(
    private readonly profiles: CustomerProfilesRepository,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {}

  async assertCanDrive(userId: string | null, startAt: Date, endAt: Date = startAt): Promise<void> {
    if (userId === null) {
      throw new ConflictException({
        message: 'A customer account with valid driver-license details is required',
        code: 'CUSTOMER_ACCOUNT_REQUIRED_FOR_PICKUP',
      });
    }
    await this.requireCustomer(userId);
    const profile = await this.profiles.lock(userId);
    const readiness = this.evaluateReadiness(profile, startAt, endAt);
    if (readiness.isReady) return;

    const failedChecks = readiness.checks
      .filter((item) => item.result !== DriverReadinessResult.OK)
      .map((item) => item.check);
    const isLicenceIssue = failedChecks.some(
      (check) =>
        check === DriverReadinessCheck.LICENCE_NUMBER ||
        check === DriverReadinessCheck.LICENCE_CATEGORY_B ||
        check === DriverReadinessCheck.LICENCE_VALIDITY,
    );
    throw new ConflictException({
      message: isLicenceIssue
        ? 'Pickup requires a valid category B driving licence for the full rental period.'
        : 'Pickup requires a complete driver profile (contact phone and minimum age 18+).',
      code: isLicenceIssue ? 'CUSTOMER_LICENCE_REQUIRED' : 'CUSTOMER_DRIVER_NOT_READY',
      params: { failedChecks },
    });
  }

  private async requireCustomer(userId: string): Promise<void> {
    const user = await this.auth.findActiveUser(userId);
    if (user === null || user.role !== UserRole.CUSTOMER) {
      throw new NotFoundException({ message: 'Customer not found', code: 'CUSTOMER_NOT_FOUND' });
    }
  }

  /** Profile completeness for a planned rental (or today), checked before booking. */
  async getDriverReadiness(
    userId: string,
    startAt: Date = new Date(),
    endAt: Date = startAt,
  ): Promise<DriverReadiness> {
    await this.requireCustomer(userId);
    return this.evaluateReadiness(await this.profiles.findByUserId(userId), startAt, endAt);
  }

  /** Batched profiles with today's readiness for one page of the customer directory. */
  async getProfileSummaries(
    userIds: readonly string[],
  ): Promise<Map<string, { profile: CustomerProfileResponseDto; readiness: DriverReadiness }>> {
    const profiles = await this.profiles.findByUserIds(userIds);
    const byUserId = new Map(profiles.map((profile) => [profile.userId, profile]));
    const now = new Date();
    return new Map(
      userIds.map((userId) => {
        const profile = byUserId.get(userId) ?? null;
        return [
          userId,
          {
            profile: CustomerProfileResponseDto.fromEntity(userId, profile),
            readiness: this.evaluateReadiness(profile, now, now),
          },
        ];
      }),
    );
  }

  private evaluateReadiness(
    profile: CustomerProfile | null,
    startAt: Date,
    endAt: Date,
  ): DriverReadiness {
    if (endAt.getTime() < startAt.getTime()) {
      throw new BadRequestException({
        message: 'endAt must not be before startAt',
        code: 'CUSTOMER_READINESS_DATES_INVALID',
      });
    }
    const timeZone = getBusinessTimeZone(this.config);
    return evaluateDriverReadiness(profile, {
      startDate: getLocalDate(startAt, timeZone),
      endDate: getLocalDate(endAt, timeZone),
    });
  }

  findUserIdsByPhone(query: string): Promise<string[]> {
    return this.profiles.findUserIdsByPhone(query);
  }

  async getProfile(userId: string): Promise<CustomerProfileResponseDto> {
    await this.requireCustomer(userId);
    return CustomerProfileResponseDto.fromEntity(userId, await this.profiles.findByUserId(userId));
  }

  async updateProfile(
    userId: string,
    input: UpdateCustomerProfileDto,
    source: AuditSource = AuditSource.REST,
    actorUserId: string = userId,
  ): Promise<CustomerProfileResponseDto> {
    await this.requireCustomer(userId);
    return this.saveProfile(userId, input, source, actorUserId);
  }

  @Transactional()
  private async saveProfile(
    userId: string,
    input: UpdateCustomerProfileDto,
    source: AuditSource = AuditSource.REST,
    actorUserId: string = userId,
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
    if (input.driverLicenseValidUntil !== undefined) {
      profile.driverLicenseValidUntil = input.driverLicenseValidUntil;
    }
    if (input.driverLicenseCategories !== undefined) {
      profile.driverLicenseCategories = [...input.driverLicenseCategories].sort();
    }
    if (input.phone !== undefined) profile.phone = input.phone?.trim() ?? null;
    if (input.driverLicenseNumber !== undefined) {
      profile.driverLicenseNumber = input.driverLicenseNumber?.trim().toUpperCase() ?? null;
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
      actorUserId,
      source,
      action: 'update_customer_profile',
      entityType: 'customer_profile',
      entityId: userId,
      metadata: { changedFields: Object.keys(input) },
    });
    return CustomerProfileResponseDto.fromEntity(userId, saved);
  }
}
