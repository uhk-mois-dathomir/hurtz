import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';

import {
  VehicleEvent,
  VehicleEventType,
} from '../entities/vehicle-event.entity';
import { Vehicle } from '../entities/vehicle.entity';

@Injectable()
export class VehicleEventsRepository {
  constructor(
    @InjectRepository(VehicleEvent)
    private readonly repository: Repository<VehicleEvent>,
  ) {}

  async record(
    vehicle: Vehicle,
    eventType: VehicleEventType,
    metadata?: Record<string, unknown>,
    actorUserId?: string,
  ): Promise<void> {
    await this.repository.save(
      this.repository.create(this.toEvent(vehicle, eventType, metadata, actorUserId)),
    );
  }

  async recordWithManager(
    manager: EntityManager,
    vehicle: Vehicle,
    eventType: VehicleEventType,
    metadata?: Record<string, unknown>,
    actorUserId?: string,
  ): Promise<void> {
    const repository = manager.getRepository(VehicleEvent);
    await repository.save(
      repository.create(this.toEvent(vehicle, eventType, metadata, actorUserId)),
    );
  }

  findByVehicleId(vehicleId: string, limit = 100): Promise<VehicleEvent[]> {
    return this.repository.find({
      where: { vehicleId },
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }

  private toEvent(
    vehicle: Vehicle,
    eventType: VehicleEventType,
    metadata?: Record<string, unknown>,
    actorUserId?: string,
  ) {
    return {
      actorUserId: actorUserId ?? null,
      vehicleId: vehicle.id,
      eventType,
      status: vehicle.status,
      odometerKm: vehicle.odometerKm,
      branchName: vehicle.branchName,
      latitude: vehicle.latitude,
      longitude: vehicle.longitude,
      metadata: metadata ?? null,
    };
  }
}
