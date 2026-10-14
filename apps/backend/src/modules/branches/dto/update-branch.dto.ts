import { Type } from 'class-transformer';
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

// TODO(contract): name, address, latitude, longitude and isActive have no @ApiProperty,
// so the published request schema omits them. Annotate them, then `pnpm api:client`.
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

  @ApiPropertyOptional({ example: 'Europe/Prague' })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsTimeZone()
  timeZone?: string;

  @ApiPropertyOptional({ description: 'New branch name; its identifier stays unchanged' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;
  @IsOptional()
  @IsString()
  @MaxLength(240)
  address?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
