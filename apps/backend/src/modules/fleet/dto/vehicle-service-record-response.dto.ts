import { ApiProperty } from '@nestjs/swagger';

import type { VehicleServiceRecord } from '../entities/vehicle-service-record.entity';

export class VehicleServiceRecordResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  vehicleId!: string;

  @ApiProperty({ format: 'uuid' })
  vehicleBlockId!: string | null;

  completedAt!: Date;

  result!: string;

  provider!: string | null;

  cost!: number;

  currency!: string;

  odometerKm!: number;

  createdAt!: Date;

  static fromEntity(this: void, record: VehicleServiceRecord): VehicleServiceRecordResponseDto {
    return {
      id: record.id,
      vehicleId: record.vehicleId,
      vehicleBlockId: record.vehicleBlockId,
      completedAt: record.completedAt,
      result: record.result,
      provider: record.provider,
      cost: record.cost,
      currency: record.currency,
      odometerKm: record.odometerKm,
      createdAt: record.createdAt,
    };
  }
}
