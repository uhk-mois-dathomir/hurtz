import { DriverLicenseCategory } from '../types/driver-license-category';
import { ApiProperty } from '@nestjs/swagger';
import type { CustomerProfile } from '../entities/customer-profile.entity';

export class CustomerProfileResponseDto {
  @ApiProperty({ format: 'date' }) dateOfBirth!: string | null;
  @ApiProperty({ format: 'date' }) driverLicenseValidUntil!: string | null;
  driverLicenseCategories!: DriverLicenseCategory[];

  @ApiProperty({ format: 'uuid' }) userId!: string;
  phone!: string | null;
  driverLicenseNumber!: string | null;
  static fromProfile(userId: string, profile: CustomerProfile | null): CustomerProfileResponseDto {
    return {
      userId,
      dateOfBirth: profile?.dateOfBirth ?? null,
      driverLicenseValidUntil: profile?.driverLicenseValidUntil ?? null,
      driverLicenseCategories: profile?.driverLicenseCategories ?? [],
      phone: profile?.phone ?? null,
      driverLicenseNumber: profile?.driverLicenseNumber ?? null,
    };
  }
}
