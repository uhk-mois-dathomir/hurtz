import { ApiProperty } from '@nestjs/swagger';
import { VehicleBlock } from '../entities/vehicle-block.entity';

export class VehicleBlockResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ format: 'uuid' })
  vehicleId!: string;
  @ApiProperty()
  startAt!: Date;
  @ApiProperty()
  endAt!: Date;
  @ApiProperty()
  reason!: string;
  @ApiProperty()
  createdAt!: Date;

  static fromEntity(this: void, block: VehicleBlock): VehicleBlockResponseDto {
    return {
      id: block.id,
      vehicleId: block.vehicleId,
      startAt: block.startAt,
      endAt: block.endAt,
      reason: block.reason,
      createdAt: block.createdAt,
    };
  }
}
