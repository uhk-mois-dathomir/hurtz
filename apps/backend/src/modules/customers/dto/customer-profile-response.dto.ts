import { ApiProperty } from '@nestjs/swagger';
import type { CustomerProfile } from '../entities/customer-profile.entity';

export class CustomerProfileResponseDto {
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
      phone: profile?.phone ?? null,
      driverLicenseNumber: profile?.driverLicenseNumber ?? null,
      driverLicenseVerifiedAt: profile?.driverLicenseVerifiedAt ?? null,
      driverLicenseVerifiedBy: profile?.driverLicenseVerifiedBy ?? null,
    };
  }
}
