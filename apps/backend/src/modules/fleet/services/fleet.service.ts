import { FleetFleetVehicleResponseDto } from '../../vehicles/dto/fleet-vehicle-response.dto';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { CreateFleetVehicleDto } from '../dto/create-fleet-vehicle.dto';
import { UpdateFleetVehicleDto } from '../dto/update-fleet-vehicle.dto';

@Injectable()
export class FleetService {
  constructor(
    private readonly vehiclesService: VehiclesService,
    private readonly reservationsService: ReservationsService,
  ) {}

  list(): Promise<FleetVehicleResponseDto[]> {
    return this.vehiclesService.listFleet();
  }

  create(dto: CreateFleetVehicleDto): Promise<FleetVehicleResponseDto> {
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

  async update(
    id: string,
    dto: UpdateFleetVehicleDto,
  ): Promise<FleetVehicleResponseDto> {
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
