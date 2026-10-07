import { ConflictException, Injectable } from '@nestjs/common';

import { BranchesService } from '../../branches/services/branches.service';
import { ReservationsService } from '../../reservations/services/reservations.service';
import { FleetVehicleResponseDto } from '../../vehicles/dto/fleet-vehicle-response.dto';
import { VehicleEventResponseDto } from '../../vehicles/dto/vehicle-event-response.dto';
import { VehicleStatus } from '../../vehicles/entities/vehicle.entity';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { CreateFleetVehicleDto } from '../dto/create-fleet-vehicle.dto';
import { FleetVehiclesQueryDto } from '../dto/fleet-vehicles-query.dto';
import { UpdateFleetVehicleDto } from '../dto/update-fleet-vehicle.dto';

@Injectable()
export class FleetService {
  constructor(
    private readonly vehiclesService: VehiclesService,
    private readonly reservationsService: ReservationsService,
    private readonly branchesService: BranchesService,
  ) {}

  list(query: FleetVehiclesQueryDto): Promise<FleetVehicleResponseDto[]> {
    return this.vehiclesService.listFleet(query.page, query.limit);
  }

  async create(dto: CreateFleetVehicleDto): Promise<FleetVehicleResponseDto> {
    await this.branchesService.assertActive(dto.branchName);

    return this.vehiclesService.createFleetVehicle({
      make: dto.make,
      model: dto.model,
      registrationPlate: dto.registrationPlate,
      category: dto.category,
      transmission: dto.transmission,
      fuelType: dto.fuelType,
      seats: dto.seats,
      dailyRate: dto.dailyRate,
      currency: dto.currency,
      status: dto.status,
      odometerKm: dto.odometerKm,
      branchName: dto.branchName,
      latitude: dto.latitude ?? null,
      longitude: dto.longitude ?? null,
    });
  }

  history(id: string): Promise<VehicleEventResponseDto[]> {
    return this.vehiclesService.getHistory(id);
  }

  async update(
    id: string,
    dto: UpdateFleetVehicleDto,
  ): Promise<FleetVehicleResponseDto> {
    if (dto.branchName !== undefined) {
      await this.branchesService.assertActive(dto.branchName);
    }

    if (
      dto.status === VehicleStatus.MAINTENANCE ||
      dto.status === VehicleStatus.INACTIVE
    ) {
      const hasFutureReservation =
        await this.reservationsService.hasFutureConfirmedReservation(id);
      if (hasFutureReservation) {
        throw new ConflictException(
          'Vehicle has an active or future confirmed reservation',
        );
      }
    }

    return this.vehiclesService.updateFleetVehicle(id, dto);
  }
}
