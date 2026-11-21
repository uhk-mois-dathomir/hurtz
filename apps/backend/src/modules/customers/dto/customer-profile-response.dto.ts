import { ApiProperty } from '@nestjs/swagger';

import type { CustomerProfile } from '../entities/customer-profile.entity';
import { DriverLicenseCategory } from '../types/driver-license-category';

export class CustomerProfileResponseDto {
  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty({ format: 'date' })
  dateOfBirth!: string | null;

  phone!: string | null;

  driverLicenseNumber!: string | null;

  @ApiProperty({ format: 'date' })
  driverLicenseValidUntil!: string | null;

  driverLicenseCategories!: DriverLicenseCategory[];

  static fromProfile(userId: string, profile: CustomerProfile | null): CustomerProfileResponseDto {
    return {
      userId,
      dateOfBirth: profile?.dateOfBirth ?? null,
      phone: profile?.phone ?? null,
      driverLicenseNumber: profile?.driverLicenseNumber ?? null,
      driverLicenseValidUntil: profile?.driverLicenseValidUntil ?? null,
      driverLicenseCategories: profile?.driverLicenseCategories ?? [],
    };
  }
}
