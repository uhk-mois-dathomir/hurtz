import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { VehicleImage } from '../entities/vehicle-image.entity';
import type { VehicleImageInputDto } from '../dto/vehicle-images.dto';
@Injectable()
export class VehicleImagesRepository {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  private get repository(): Repository<VehicleImage> {
    return this.txHost.tx.getRepository(VehicleImage);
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
