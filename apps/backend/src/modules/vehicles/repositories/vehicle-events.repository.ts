import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import type { Repository } from 'typeorm';

import { DEFAULT_PAGE, MAX_PAGE_LIMIT } from '../../../common/dto/pagination';
import { VehicleEvent, VehicleEventType } from '../entities/vehicle-event.entity';
import { Vehicle } from '../entities/vehicle.entity';

@Injectable()
export class VehicleEventsRepository {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  private get repository(): Repository<VehicleEvent> {
    return this.txHost.tx.getRepository(VehicleEvent);
  }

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

  countByVehicleId(vehicleId: string): Promise<number> {
    return this.repository.count({ where: { vehicleId } });
  }

  findByVehicleId(
    vehicleId: string,
    page = DEFAULT_PAGE,
    limit = MAX_PAGE_LIMIT,
    includeTotal = true,
  ): Promise<VehicleEvent[]> {
    return this.repository.find({
      where: { vehicleId },
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (page - 1) * limit,
      take: limit + (includeTotal ? 0 : 1),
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
