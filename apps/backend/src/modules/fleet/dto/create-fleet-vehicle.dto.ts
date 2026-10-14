import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ValidateIf,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  Matches,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

import {
  FuelType,
  Transmission,
  VehicleCategory,
  VehicleStatus,
} from '../../vehicles/entities/vehicle.entity';
import { normalizeVin, VIN_PATTERN } from '../../vehicles/validation/vin';

// TODO(contract): 16 of the 20 properties below have no @ApiProperty, so the published
// request schema lists only the four that do. Annotate the rest (mirroring the
// class-validator bounds), then `pnpm api:client`.
export class CreateFleetVehicleDto {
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

  @ApiProperty({
    minimum: 0,
    maximum: 99999999.99,
    description: 'Agreed security deposit in vehicle currency',
  })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99999999.99)
  depositAmount?: number;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  make!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(80)
  model!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(20)
  registrationPlate!: string;

  @ApiProperty({ example: 'TMBJG7NE7L0123456', minLength: 17, maxLength: 17 })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeVin(value) : value,
  )
  @IsString()
  @Matches(VIN_PATTERN, { message: 'VIN must be exactly 17 characters without I, O or Q' })
  vin!: string;

  @IsEnum(VehicleCategory)
  category!: VehicleCategory;

  @IsEnum(Transmission)
  transmission!: Transmission;

  @IsEnum(FuelType)
  fuelType!: FuelType;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  seats!: number;

  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99_999_999.99)
  dailyRate!: number;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{3}$/)
  currency: string = 'CZK';

  @IsOptional()
  @IsEnum(VehicleStatus)
  @IsIn([VehicleStatus.AVAILABLE, VehicleStatus.MAINTENANCE, VehicleStatus.INACTIVE])
  status: VehicleStatus = VehicleStatus.AVAILABLE;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  odometerKm!: number;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  branchName!: string;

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
