import { PublicVehicleResponseDto } from './public-vehicle-response.dto';
import type { VehicleImage } from '../entities/vehicle-image.entity';

export class VehicleThumbnailDto {
  url!: string;

  description!: string;
}

type PublicVehicle = Parameters<typeof PublicVehicleResponseDto.fromEntity>[0];

/**
 * Catalog listings carry the first photo so a result page renders without one request per card.
 * Reservation snapshots keep the plain {@link PublicVehicleResponseDto} shape instead.
 */
export class PublicVehicleListItemResponseDto extends PublicVehicleResponseDto {
  thumbnail!: VehicleThumbnailDto | null;

  static override fromEntity(
    this: void,
    vehicle: PublicVehicle,
    thumbnail: Pick<VehicleImage, 'url' | 'description'> | null = null,
  ): PublicVehicleListItemResponseDto {
    return {
      ...PublicVehicleResponseDto.fromEntity(vehicle),
      thumbnail:
        thumbnail === null ? null : { url: thumbnail.url, description: thumbnail.description },
    };
  }
}
