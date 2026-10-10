import { ApiProperty } from '@nestjs/swagger';
import type { VehicleServiceRecord } from '../entities/vehicle-service-record.entity';
export class VehicleServiceRecordResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) vehicleId!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) vehicleBlockId!: string | null;
  @ApiProperty({ type: String, format: 'date-time' }) completedAt!: Date;
  @ApiProperty() result!: string;
  @ApiProperty({ type: String, nullable: true }) provider!: string | null;
  @ApiProperty() cost!: number;
  @ApiProperty() currency!: string;
  @ApiProperty() odometerKm!: number;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: Date;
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
