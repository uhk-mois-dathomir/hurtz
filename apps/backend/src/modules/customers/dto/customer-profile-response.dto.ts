import { DriverLicenseCategory } from '../types/driver-license-category';
import { ApiProperty } from '@nestjs/swagger';
import type { CustomerProfile } from '../entities/customer-profile.entity';

export class CustomerProfileResponseDto {
  @ApiProperty({ type: String, format: 'date', nullable: true }) dateOfBirth!: string | null;
  @ApiProperty({ type: String, format: 'date', nullable: true }) driverLicenseValidUntil!:
    string | null;
  @ApiProperty({ enum: DriverLicenseCategory, isArray: true })
  driverLicenseCategories!: DriverLicenseCategory[];

  @ApiProperty({ format: 'uuid' }) userId!: string;
  @ApiProperty({ type: String, nullable: true }) phone!: string | null;
  @ApiProperty({ type: String, nullable: true }) driverLicenseNumber!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  driverLicenseVerifiedAt!: Date | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) driverLicenseVerifiedBy!:
    string | null;
  static fromProfile(userId: string, profile: CustomerProfile | null): CustomerProfileResponseDto {
    return {
      userId,
      dateOfBirth: profile?.dateOfBirth ?? null,
      driverLicenseValidUntil: profile?.driverLicenseValidUntil ?? null,
      driverLicenseCategories: profile?.driverLicenseCategories ?? [],
      phone: profile?.phone ?? null,
      driverLicenseNumber: profile?.driverLicenseNumber ?? null,
      driverLicenseVerifiedAt: profile?.driverLicenseVerifiedAt ?? null,
      driverLicenseVerifiedBy: profile?.driverLicenseVerifiedBy ?? null,
    };
  }
}
