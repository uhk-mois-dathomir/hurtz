import { ApiProperty } from '@nestjs/swagger';

import {
  FuelType,
  Transmission,
  Vehicle,
  VehicleCategory,
  VehicleStatus,
} from '../entities/vehicle.entity';

export class FleetVehicleResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  make!: string;

  @ApiProperty()
  model!: string;

  @ApiProperty()
  registrationPlate!: string;

  @ApiProperty({ type: String, nullable: true, example: 'TMBJG7NE7L0123456' })
  vin!: string | null;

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

  @ApiProperty({ type: Number, nullable: true }) includedKmPerDay!: number | null;
  @ApiProperty({ minimum: 0 }) extraKmRate!: number;
  @ApiProperty({ minimum: 0 }) lateReturnHourlyRate!: number;
  @ApiProperty({ minimum: 0 }) depositAmount!: number;

  @ApiProperty()
  currency!: string;

  @ApiProperty({ enum: VehicleStatus })
  status!: VehicleStatus;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty()
  odometerKm!: number;

  @ApiProperty()
  branchName!: string;

  @ApiProperty({ type: Number, nullable: true })
  latitude!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  longitude!: number | null;

  static fromEntity(this: void, vehicle: Vehicle): FleetVehicleResponseDto {
    return {
      id: vehicle.id,
      make: vehicle.make,
      model: vehicle.model,
      registrationPlate: vehicle.registrationPlate,
      vin: vehicle.vin,
      category: vehicle.category,
      transmission: vehicle.transmission,
      fuelType: vehicle.fuelType,
      seats: vehicle.seats,
      dailyRate: vehicle.dailyRate,
      includedKmPerDay: vehicle.includedKmPerDay,
      extraKmRate: vehicle.extraKmRate,
      lateReturnHourlyRate: vehicle.lateReturnHourlyRate,
      depositAmount: vehicle.depositAmount,
      currency: vehicle.currency,
      status: vehicle.status,
      isActive: vehicle.isActive,
      odometerKm: vehicle.odometerKm,
      branchName: vehicle.branchName,
      latitude: vehicle.latitude,
      longitude: vehicle.longitude,
    };
  }
}
