import { Injectable } from '@nestjs/common';

import { VehicleResponseDto } from '../../vehicles/dto/vehicle-response.dto';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { CreateFleetVehicleDto } from '../dto/create-fleet-vehicle.dto';
import { UpdateFleetVehicleDto } from '../dto/update-fleet-vehicle.dto';

@Injectable()
export class FleetService {
  constructor(private readonly vehiclesService: VehiclesService) {}

  list(): Promise<VehicleResponseDto[]> {
    return this.vehiclesService.listFleet();
  }

  create(dto: CreateFleetVehicleDto): Promise<VehicleResponseDto> {
    return this.vehiclesService.createFleetVehicle({
      make: dto.make,
      model: dto.model,
      registrationPlate: dto.registrationPlate,
      category: dto.category,
      transmission: dto.transmission,
      fuelType: dto.fuelType,
      seats: dto.seats,
      dailyRate: dto.dailyRate,
      status: dto.status,
      odometerKm: dto.odometerKm,
      branchName: dto.branchName,
      latitude: dto.latitude ?? null,
      longitude: dto.longitude ?? null,
    });
  }

  update(id: string, dto: UpdateFleetVehicleDto): Promise<VehicleResponseDto> {
    return this.vehiclesService.updateFleetVehicle(id, dto);
  }
}
