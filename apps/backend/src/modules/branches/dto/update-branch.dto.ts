import { Transform, Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { BranchOpeningHoursDto } from './branch-opening-hours.dto';
import {
  IsBoolean,
  IsNumber,
  IsArray,
  ArrayMaxSize,
  ValidateNested,
  IsTimeZone,
  ValidateIf,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class UpdateBranchDto {
  @ApiPropertyOptional({
    type: [BranchOpeningHoursDto],
    nullable: true,
    description: 'null = unrestricted; [] = closed all week',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(42)
  @ValidateNested({ each: true })
  @Type(() => BranchOpeningHoursDto)
  openingHours?: BranchOpeningHoursDto[] | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    minLength: 1,
    maxLength: 1000,
    description:
      'Public parking and key drop instructions. Set to null to disable after-hours returns.',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  afterHoursReturnInstructions?: string | null;

  @ApiPropertyOptional({ example: 'Europe/Prague' })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsTimeZone()
  timeZone?: string;

  @ApiPropertyOptional({
    minLength: 1,
    maxLength: 120,
    description: 'New branch name; its identifier stays unchanged',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ maxLength: 240, example: 'Wilsonova 300/8, 110 00 Praha 1' })
  @IsOptional()
  @IsString()
  @MaxLength(240)
  address?: string;

  @ApiPropertyOptional({ minimum: -90, maximum: 90, example: 50.0832 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({ minimum: -180, maximum: 180, example: 14.4356 })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @ApiPropertyOptional({ description: 'Deactivated branches stay bookable for existing rentals' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
