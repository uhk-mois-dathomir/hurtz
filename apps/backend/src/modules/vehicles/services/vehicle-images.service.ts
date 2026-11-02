import { Transactional } from '@nestjs-cls/transactional';
import { Injectable, NotFoundException } from '@nestjs/common';

import { AuditService } from '../../audit/services/audit.service';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { VehiclesRepository } from '../repositories/vehicles.repository';
import { VehicleImagesRepository } from '../repositories/vehicle-images.repository';
import { ReplaceVehicleImagesDto, VehicleImageResponseDto } from '../dto/vehicle-images.dto';
import type { VehicleImage } from '../entities/vehicle-image.entity';
function toResponse(image: VehicleImage): VehicleImageResponseDto {
  return { id: image.id, url: image.url, description: image.description, position: image.position };
}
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
    if (vehicle === null) throw new NotFoundException('Vehicle not found');
    return (await this.images.list(vehicleId)).map(toResponse);
  }
  @Transactional()
  async replace(
    vehicleId: string,
    input: ReplaceVehicleImagesDto,
    actorUserId: string,
    source: AuditSource = AuditSource.REST,
  ): Promise<VehicleImageResponseDto[]> {
    if ((await this.vehicles.findByIdForUpdate(vehicleId)) === null)
      throw new NotFoundException('Vehicle not found');
    const images = await this.images.replace(vehicleId, input.images);
    await this.audit.record({
      actorUserId,
      source,
      action: 'replace_vehicle_images',
      entityType: 'vehicle',
      entityId: vehicleId,
      metadata: { imageCount: images.length },
    });
    return images.map(toResponse);
  }
}
