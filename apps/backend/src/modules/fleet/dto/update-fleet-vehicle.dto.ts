import { Transform } from 'class-transformer';
import { ApiPropertyOptional, PartialType, PickType } from '@nestjs/swagger';
import { IsEnum, IsIn, IsOptional, IsString, Matches, ValidateIf } from 'class-validator';

import { VehicleStatus } from '../../vehicles/entities/vehicle.entity';
import { normalizeVin, VIN_PATTERN } from '../../vehicles/validation/vin';
import { CreateFleetVehicleDto } from './create-fleet-vehicle.dto';

export class UpdateFleetVehicleDto extends PartialType(
  PickType(CreateFleetVehicleDto, [
    'make',
    'model',
    'registrationPlate',
    'category',
    'transmission',
    'fuelType',
    'seats',
    'dailyRate',
    'branchName',
    'odometerKm',
    'latitude',
    'longitude',
  ] as const),
) {
  // Old fleet records can be updated to supply VIN; a client cannot clear a known VIN.
  @ApiPropertyOptional({ example: 'TMBJG7NE7L0123456', minLength: 17, maxLength: 17 })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeVin(value) : value,
  )
  @IsString()
  @Matches(VIN_PATTERN, { message: 'VIN must be exactly 17 characters without I, O or Q' })
  vin?: string;

  @ApiPropertyOptional({
    enum: [VehicleStatus.AVAILABLE, VehicleStatus.MAINTENANCE, VehicleStatus.INACTIVE],
    description: 'RENTED belongs to the reservation pick-up workflow and cannot be set here',
  })
  @IsOptional()
  @IsEnum(VehicleStatus)
  @IsIn([VehicleStatus.AVAILABLE, VehicleStatus.MAINTENANCE, VehicleStatus.INACTIVE])
  status?: VehicleStatus;
}
