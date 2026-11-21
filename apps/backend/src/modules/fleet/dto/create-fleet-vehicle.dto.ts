import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

import { MAX_MONEY_AMOUNT } from '../../../common/validation/money';
import {
  FuelType,
  Transmission,
  VehicleCategory,
  VehicleStatus,
} from '../../vehicles/entities/vehicle.entity';
import { normalizeVin, VIN_PATTERN } from '../../vehicles/validation/vin';

export class CreateFleetVehicleDto {
  @ApiProperty({ example: 'Skoda' })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  make!: string;

  @ApiProperty({ example: 'Octavia' })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  model!: string;

  @ApiProperty({ example: '1AB 2345' })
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

  @ApiProperty({ example: 5 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  seats!: number;

  @ApiProperty({ example: 1290 })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(MAX_MONEY_AMOUNT)
  dailyRate!: number;

  @ApiPropertyOptional({ example: 'CZK' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{3}$/)
  currency: string = 'CZK';

  @ApiPropertyOptional({
    description: 'RENTED belongs to the reservation pick-up workflow and cannot be set here',
  })
  @IsOptional()
  @IsEnum(VehicleStatus)
  @IsIn([VehicleStatus.AVAILABLE, VehicleStatus.MAINTENANCE, VehicleStatus.INACTIVE])
  status: VehicleStatus = VehicleStatus.AVAILABLE;

  @ApiProperty({ example: 12500 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  odometerKm!: number;

  @ApiProperty({ example: 'Praha' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  branchName!: string;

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
}
