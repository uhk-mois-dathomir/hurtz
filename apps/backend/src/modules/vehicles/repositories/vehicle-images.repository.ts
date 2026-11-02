import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import { In, type Repository } from 'typeorm';
import { VehicleImage } from '../entities/vehicle-image.entity';
import type { VehicleImageInputDto } from '../dto/vehicle-images.dto';
// Catalog cards show the photo an administrator ordered first.
const PRIMARY_IMAGE_POSITION = 0;

@Injectable()
export class VehicleImagesRepository {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  private get repository(): Repository<VehicleImage> {
    return this.txHost.tx.getRepository(VehicleImage);
  }

  findPrimaryByVehicleIds(vehicleIds: readonly string[]): Promise<VehicleImage[]> {
    if (vehicleIds.length === 0) return Promise.resolve([]);
    return this.repository.find({
      where: { vehicleId: In([...vehicleIds]), position: PRIMARY_IMAGE_POSITION },
      select: { vehicleId: true, url: true, description: true },
    });
  }

  list(vehicleId: string): Promise<VehicleImage[]> {
    return this.repository.find({
      where: { vehicleId },
      order: { position: 'ASC' },
    });
  }
  async replace(vehicleId: string, images: VehicleImageInputDto[]): Promise<VehicleImage[]> {
    const repository = this.txHost.tx.getRepository(VehicleImage);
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
