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
import { ApiProperty } from '@nestjs/swagger';

export class VehicleImageInputDto {
  @ApiProperty({ example: 'https://example.com/car.jpg' })
  @IsUrl({ protocols: ['https', 'http'], require_protocol: true, disallow_auth: true })
  @MaxLength(2048)
  url!: string;

  @ApiProperty({ example: 'Front view' })
  @IsString()
  @Matches(/\S/, { message: 'Description cannot be blank' })
  @MaxLength(240)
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
  @ApiProperty({ format: 'uuid' }) id!: string;
  url!: string;
  @ApiProperty({ minimum: 0, maximum: 19 }) position!: number;
  description!: string;
}
