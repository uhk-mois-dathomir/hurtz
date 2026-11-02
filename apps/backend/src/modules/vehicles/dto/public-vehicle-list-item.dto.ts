import { ApiProperty } from '@nestjs/swagger';

import { PublicVehicleResponseDto } from './public-vehicle-response.dto';
import type { VehicleImage } from '../entities/vehicle-image.entity';

export class VehicleThumbnailDto {
  @ApiProperty()
  url!: string;

  @ApiProperty()
  description!: string;
}

type PublicVehicle = Parameters<typeof PublicVehicleResponseDto.fromEntity>[0];

/**
 * Catalog listings carry the first photo so a result page renders without one request per card.
 * Reservation snapshots keep the plain {@link PublicVehicleResponseDto} shape instead.
 */
export class PublicVehicleListItemResponseDto extends PublicVehicleResponseDto {
  @ApiProperty({ type: VehicleThumbnailDto, nullable: true })
  thumbnail!: VehicleThumbnailDto | null;

  static fromVehicle(
    this: void,
    vehicle: PublicVehicle,
    thumbnail: Pick<VehicleImage, 'url' | 'description'> | null,
  ): PublicVehicleListItemResponseDto {
    return {
      ...PublicVehicleResponseDto.fromEntity(vehicle),
      thumbnail:
        thumbnail === null ? null : { url: thumbnail.url, description: thumbnail.description },
    };
  }
}
