import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** Items of the visual inspection the rental office ticks off at hand-over. */
export enum VehicleInspectionItem {
  EXTERIOR_WITHOUT_DAMAGE = 'EXTERIOR_WITHOUT_DAMAGE',
  INTERIOR_CLEAN = 'INTERIOR_CLEAN',
  LIGHTS_AND_TYRES_OK = 'LIGHTS_AND_TYRES_OK',
  KEYS_AND_DOCUMENTS = 'KEYS_AND_DOCUMENTS',
}

export class VehicleHandoverDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  odometerKm!: number;

  @ApiPropertyOptional({ description: 'Fuel or battery level in percent.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  fuelPercent?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  conditionNotes?: string;

  @ApiPropertyOptional({
    enum: VehicleInspectionItem,
    enumName: 'VehicleInspectionItem',
    isArray: true,
    description: 'Inspection items confirmed as fine; recorded in the audit trail.',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsEnum(VehicleInspectionItem, { each: true })
  inspectionChecklist?: VehicleInspectionItem[];
}
