import { ApiProperty } from '@nestjs/swagger';

import { VehicleEvent, VehicleEventType } from '../entities/vehicle-event.entity';
import { VehicleStatus } from '../entities/vehicle.entity';

export class VehicleEventResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: VehicleEventType })
  eventType!: VehicleEventType;

  @ApiProperty({ nullable: true, format: 'uuid' })
  actorUserId!: string | null;

  @ApiProperty({ enum: VehicleStatus, nullable: true })
  status!: VehicleStatus | null;

  @ApiProperty({ nullable: true })
  odometerKm!: number | null;

  @ApiProperty({ nullable: true })
  branchName!: string | null;

  @ApiProperty({ nullable: true })
  latitude!: number | null;

  @ApiProperty({ nullable: true })
  longitude!: number | null;

  @ApiProperty()
  createdAt!: Date;

  static fromEntity(this: void, event: VehicleEvent): VehicleEventResponseDto {
    return {
      id: event.id,
      eventType: event.eventType,
      actorUserId: event.actorUserId,
      status: event.status,
      odometerKm: event.odometerKm,
      branchName: event.branchName,
      latitude: event.latitude,
      longitude: event.longitude,
      createdAt: event.createdAt,
    };
  }
}
