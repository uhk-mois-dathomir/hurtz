import { Type } from 'class-transformer';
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
} from 'class-validator';

import { FuelType, Transmission, VehicleCategory, VehicleStatus } from '../../vehicles/entities/vehicle.entity';

export class UpdateFleetVehicleDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80)
  make?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80)
  model?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(20)
  registrationPlate?: string;
  @IsOptional() @IsEnum(VehicleCategory)
  category?: VehicleCategory;
  @IsOptional() @IsEnum(Transmission)
  transmission?: Transmission;
  @IsOptional() @IsEnum(FuelType)
  fuelType?: FuelType;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20)
  seats?: number;
  @IsOptional() @Type(() => Number) @IsNumber({maxDecimalPlaces:2}) @Min(0) @Max(99_999_999.99)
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
