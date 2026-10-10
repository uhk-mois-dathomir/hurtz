import { ApiProperty } from '@nestjs/swagger';

import { FuelType, Transmission, Vehicle, VehicleCategory } from '../entities/vehicle.entity';

export class PublicVehicleResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  make!: string;

  @ApiProperty()
  model!: string;

  @ApiProperty({ enum: VehicleCategory })
  category!: VehicleCategory;

  @ApiProperty({ enum: Transmission })
  transmission!: Transmission;

  @ApiProperty({ enum: FuelType })
  fuelType!: FuelType;

  @ApiProperty()
  seats!: number;

  @ApiProperty()
  dailyRate!: number;

  @ApiProperty()
  currency!: string;

  @ApiProperty()
  branchName!: string;

  static fromEntity(
    this: void,
    vehicle: Pick<
      Vehicle,
      | 'id'
      | 'make'
      | 'model'
      | 'category'
      | 'transmission'
      | 'fuelType'
      | 'seats'
      | 'dailyRate'
      | 'currency'
      | 'branchName'
    >,
  ): PublicVehicleResponseDto {
    return {
      id: vehicle.id,
      make: vehicle.make,
      model: vehicle.model,
      category: vehicle.category,
      transmission: vehicle.transmission,
      fuelType: vehicle.fuelType,
      seats: vehicle.seats,
      dailyRate: vehicle.dailyRate,
      currency: vehicle.currency,
      branchName: vehicle.branchName,
    };
  }
}
