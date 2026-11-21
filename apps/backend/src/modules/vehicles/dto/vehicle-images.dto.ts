import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

import type { VehicleImage } from '../entities/vehicle-image.entity';

export const MAX_VEHICLE_IMAGES = 20;
export const MAX_IMAGE_URL_LENGTH = 2048;
export const MAX_IMAGE_DESCRIPTION_LENGTH = 240;

export class VehicleImageInputDto {
  @ApiProperty({ example: 'https://example.com/car.jpg' })
  @IsUrl({ protocols: ['https', 'http'], require_protocol: true, disallow_auth: true })
  @MaxLength(MAX_IMAGE_URL_LENGTH)
  url!: string;

  @ApiProperty({ example: 'Front view' })
  @IsString()
  @Matches(/\S/, { message: 'Description cannot be blank' })
  @MaxLength(MAX_IMAGE_DESCRIPTION_LENGTH)
  description!: string;
}

export class ReplaceVehicleImagesDto {
  @ApiProperty({
    description:
      'Complete gallery in display order; first image is the cover. Empty array clears the gallery.',
  })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => VehicleImageInputDto)
  images!: VehicleImageInputDto[];
}

export class VehicleImageResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  url!: string;

  @ApiProperty({ minimum: 0, maximum: MAX_VEHICLE_IMAGES - 1 })
  position!: number;

  description!: string;

  static fromEntity(this: void, image: VehicleImage): VehicleImageResponseDto {
    return {
      id: image.id,
      url: image.url,
      position: image.position,
      description: image.description,
    };
  }
}
