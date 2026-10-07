import { ApiProperty } from '@nestjs/swagger';

import {
  FuelType,
  Transmission,
  Vehicle,
  VehicleCategory,
  VehicleStatus,
} from '../entities/vehicle.entity';

export class VehicleResponseDto {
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

  @ApiProperty({ enum: VehicleStatus })
  status!: VehicleStatus;

  @ApiProperty()
  odometerKm!: number;

  @ApiProperty()
  branchName!: string;

  @ApiProperty({ nullable: true })
  latitude!: number | null;

  @ApiProperty({ nullable: true })
  longitude!: number | null;

  static fromEntity(vehicle: Vehicle): VehicleResponseDto {
    return {
      id: vehicle.id,
      make: vehicle.make,
      model: vehicle.model,
      category: vehicle.category,
      transmission: vehicle.transmission,
      fuelType: vehicle.fuelType,
      seats: vehicle.seats,
      dailyRate: vehicle.dailyRate,
      status: vehicle.status,
      odometerKm: vehicle.odometerKm,
      branchName: vehicle.branchName,
      latitude: vehicle.latitude,
      longitude: vehicle.longitude,
    };
  }
}
