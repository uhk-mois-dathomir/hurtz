import { ApiProperty } from '@nestjs/swagger';
import type { DriverVerificationSnapshot } from '../entities/reservation.entity';

class DriverVerificationSnapshotDto implements DriverVerificationSnapshot {
  @ApiProperty({ format: 'uuid' }) customerUserId!: string;
  @ApiProperty() driverLicenseNumber!: string;
  @ApiProperty({ format: 'date' }) driverLicenseValidUntil!: string;
  @ApiProperty({ type: [String] }) driverLicenseCategories!: string[];
  @ApiProperty({ format: 'date-time' }) verifiedAt!: string;
  @ApiProperty({ format: 'uuid' }) verifiedBy!: string;
  @ApiProperty({ format: 'date-time' }) capturedAt!: string;
}
export class DriverVerificationResponseDto {
  @ApiProperty({
    type: DriverVerificationSnapshotDto,
    nullable: true,
    description:
      'Immutable verification captured at pickup; null before pickup or for legacy rentals',
  })
  snapshot!: DriverVerificationSnapshot | null;
}
