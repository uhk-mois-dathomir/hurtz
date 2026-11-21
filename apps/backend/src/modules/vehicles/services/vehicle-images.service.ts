import { Transactional } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';

import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { ReplaceVehicleImagesDto, VehicleImageResponseDto } from '../dto/vehicle-images.dto';
import { VehicleImagesRepository } from '../repositories/vehicle-images.repository';
import { VehiclesRepository } from '../repositories/vehicles.repository';
import { vehicleNotFoundException } from './vehicles.service';

@Injectable()
export class VehicleImagesService {
  constructor(
    private readonly vehicles: VehiclesRepository,
    private readonly images: VehicleImagesRepository,
    private readonly audit: AuditService,
  ) {}

  async list(vehicleId: string, isAdmin = false): Promise<VehicleImageResponseDto[]> {
    const vehicle = isAdmin
      ? await this.vehicles.findById(vehicleId)
      : await this.vehicles.findPublicById(vehicleId);
    if (vehicle === null) throw vehicleNotFoundException();
    return (await this.images.list(vehicleId)).map(VehicleImageResponseDto.fromEntity);
  }

  @Transactional()
  async replace(
    vehicleId: string,
    input: ReplaceVehicleImagesDto,
    actorUserId: string,
    source: AuditSource = AuditSource.REST,
  ): Promise<VehicleImageResponseDto[]> {
    if ((await this.vehicles.findByIdForUpdate(vehicleId)) === null) {
      throw vehicleNotFoundException();
    }
    const images = await this.images.replace(vehicleId, input.images);
    await this.audit.record({
      actorUserId,
      source,
      action: 'replace_vehicle_images',
      entityType: 'vehicle',
      entityId: vehicleId,
      metadata: { imageCount: images.length },
    });
    return images.map(VehicleImageResponseDto.fromEntity);
  }
}
