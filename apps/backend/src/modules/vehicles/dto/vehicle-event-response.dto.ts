import { ApiProperty } from '@nestjs/swagger';

import { VehicleEvent, VehicleEventType } from '../entities/vehicle-event.entity';
import { VehicleStatus } from '../entities/vehicle.entity';

export class VehicleEventResponseDto {
  id!: string;

  eventType!: VehicleEventType;

  @ApiProperty({ format: 'uuid' })
  actorUserId!: string | null;

  status!: VehicleStatus | null;

  odometerKm!: number | null;

  branchName!: string | null;

  latitude!: number | null;

  longitude!: number | null;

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
