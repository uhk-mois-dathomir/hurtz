import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { VehicleImage } from '../entities/vehicle-image.entity';
import type { VehicleImageInputDto } from '../dto/vehicle-images.dto';
@Injectable()
export class VehicleImagesRepository {
  constructor(
    @InjectRepository(VehicleImage) private readonly repository: Repository<VehicleImage>,
  ) {}
  list(vehicleId: string, manager?: EntityManager): Promise<VehicleImage[]> {
    return (manager?.getRepository(VehicleImage) ?? this.repository).find({
      where: { vehicleId },
      order: { position: 'ASC' },
    });
  }
  async replace(
    manager: EntityManager,
    vehicleId: string,
    images: VehicleImageInputDto[],
  ): Promise<VehicleImage[]> {
    const repository = manager.getRepository(VehicleImage);
    await repository.delete({ vehicleId });
    if (images.length === 0) return [];
    return repository.save(
      images.map((image, position) =>
        repository.create({
          vehicleId,
          position,
          url: image.url,
          description: image.description.trim(),
        }),
      ),
    );
  }
}
