import { Transform, Type } from 'class-transformer';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  Matches,
  ValidateIf,
} from 'class-validator';

import {
  FuelType,
  Transmission,
  VehicleCategory,
  VehicleStatus,
} from '../../vehicles/entities/vehicle.entity';
import { normalizeVin, VIN_PATTERN } from '../../vehicles/validation/vin';

// TODO(contract): 15 of the 19 properties below have no @ApiProperty, so the published
// request schema is incomplete. Annotate the rest (mirroring the class-validator
// bounds), then `pnpm api:client`.
export class UpdateFleetVehicleDto {
  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    minimum: 0,
    maximum: 1000000,
    description: 'Kilometres included per rental day; null means unlimited',
  })
  @ValidateIf((_object, value: unknown) => value !== undefined && value !== null)
  @IsInt()
  @Min(0)
  @Max(1000000)
  includedKmPerDay?: number | null;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 99999999.99,
    description: 'Price per excess kilometre in vehicle currency',
  })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99999999.99)
  extraKmRate?: number;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 99999999.99,
    description: 'Price per started hour after scheduled return; zero disables the charge',
  })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99999999.99)
  lateReturnHourlyRate?: number;

  @ApiPropertyOptional({
    minimum: 0,
    maximum: 99999999.99,
    description: 'Agreed security deposit in vehicle currency',
  })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99999999.99)
  depositAmount?: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  make?: string;
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  model?: string;
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(20)
  registrationPlate?: string;

  // Old fleet records can be updated to supply VIN; a client cannot clear a known VIN.
  @ApiPropertyOptional({ example: 'TMBJG7NE7L0123456', minLength: 17, maxLength: 17 })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeVin(value) : value,
  )
  @IsString()
  @Matches(VIN_PATTERN, { message: 'VIN must be exactly 17 characters without I, O or Q' })
  vin?: string;
  @IsOptional()
  @IsEnum(VehicleCategory)
  category?: VehicleCategory;
  @IsOptional()
  @IsEnum(Transmission)
  transmission?: Transmission;
  @IsOptional()
  @IsEnum(FuelType)
  fuelType?: FuelType;
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  seats?: number;
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99_999_999.99)
  dailyRate?: number;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  branchName?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  odometerKm?: number;

  @IsOptional()
  @IsEnum(VehicleStatus)
  @IsIn([VehicleStatus.AVAILABLE, VehicleStatus.MAINTENANCE, VehicleStatus.INACTIVE])
  status?: VehicleStatus;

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
}
