import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  IsTimeZone,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

import { BranchOpeningHoursDto } from './branch-opening-hours.dto';

export class CreateBranchDto {
  @ApiProperty({ example: 'Praha – Hlavní nádraží' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @ApiPropertyOptional({ example: 'Wilsonova 300/8, 110 00 Praha 1' })
  @IsOptional()
  @IsString()
  @MaxLength(240)
  address?: string;

  @ApiPropertyOptional({ example: 50.0832 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({ example: 14.4356 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @ApiPropertyOptional({ example: 'Europe/Prague' })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsTimeZone()
  timeZone?: string;

  @ApiPropertyOptional({ description: 'null = unrestricted; [] = closed all week' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(42)
  @ValidateNested({ each: true })
  @Type(() => BranchOpeningHoursDto)
  openingHours?: BranchOpeningHoursDto[] | null;

  @ApiPropertyOptional({
    description:
      'Public parking and key drop instructions. Omitted on create = enabled with standard instructions. Set to null to disable after-hours returns.',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  afterHoursReturnInstructions?: string | null;
}
