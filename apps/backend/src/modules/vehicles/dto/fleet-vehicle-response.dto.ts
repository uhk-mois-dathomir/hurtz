import { ApiProperty } from '@nestjs/swagger';

import { Vehicle, VehicleStatus } from '../entities/vehicle.entity';
import { PublicVehicleResponseDto } from './public-vehicle-response.dto';

export class FleetVehicleResponseDto extends PublicVehicleResponseDto {
  registrationPlate!: string;

  @ApiProperty({ example: 'TMBJG7NE7L0123456' })
  vin!: string | null;

  status!: VehicleStatus;

  isActive!: boolean;

  odometerKm!: number;

  latitude!: number | null;

  longitude!: number | null;

  static override fromEntity(this: void, vehicle: Vehicle): FleetVehicleResponseDto {
    return {
      ...PublicVehicleResponseDto.fromEntity(vehicle),
      registrationPlate: vehicle.registrationPlate,
      vin: vehicle.vin,
      status: vehicle.status,
      isActive: vehicle.isActive,
      odometerKm: vehicle.odometerKm,
      latitude: vehicle.latitude,
      longitude: vehicle.longitude,
    };
  }
}
