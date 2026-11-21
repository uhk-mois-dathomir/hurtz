import { ApiProperty } from '@nestjs/swagger';

import type { DriverVerificationSnapshot, Reservation } from '../entities/reservation.entity';

class DriverVerificationSnapshotDto implements DriverVerificationSnapshot {
  @ApiProperty({ format: 'uuid' })
  customerUserId!: string;

  driverLicenseNumber!: string;

  @ApiProperty({ format: 'date' })
  driverLicenseValidUntil!: string;

  driverLicenseCategories!: string[];

  @ApiProperty({ format: 'date-time' })
  capturedAt!: string;
}

export class DriverVerificationResponseDto {
  @ApiProperty({
    type: DriverVerificationSnapshotDto,
    description:
      'Immutable verification captured at pickup; null before pickup or for legacy rentals',
  })
  snapshot!: DriverVerificationSnapshot | null;

  static fromEntity(
    this: void,
    reservation: Pick<Reservation, 'driverVerificationSnapshot'>,
  ): DriverVerificationResponseDto {
    return { snapshot: reservation.driverVerificationSnapshot ?? null };
  }
}
