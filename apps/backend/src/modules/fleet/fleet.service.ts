import { Injectable } from '@nestjs/common';

import { VehicleResponseDto } from '../vehicles/dto/vehicle-response.dto';
import { VehiclesService } from '../vehicles/vehicles.service';
import { UpdateFleetVehicleDto } from './dto/update-fleet-vehicle.dto';

@Injectable()
export class FleetService {
  constructor(private readonly vehiclesService: VehiclesService) {}

  list(): Promise<VehicleResponseDto[]> {
    return this.vehiclesService.listFleet();
  }

  update(id: string, dto: UpdateFleetVehicleDto): Promise<VehicleResponseDto> {
    return this.vehiclesService.updateFleetVehicle(id, dto);
  }
}
