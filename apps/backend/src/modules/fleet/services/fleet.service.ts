import { PaginatedResponseDto, toPage } from '../../../common/dto/paginated-response.dto';
import { ConflictException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { isUniqueConstraintViolation } from '../../../common/database/postgres-errors';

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
    private readonly dataSource: DataSource,
  ) {}

  async listPage(
    query: FleetVehiclesQueryDto,
  ): Promise<PaginatedResponseDto<FleetVehicleResponseDto>> {
    const [items, total] = await Promise.all([this.list(query), this.vehiclesService.countFleet()]);
    return toPage(items, total, query.page, query.limit);
  }

  async historyPage(
    id: string,
    page: number,
    limit: number,
  ): Promise<PaginatedResponseDto<VehicleEventResponseDto>> {
    const [items, total] = await Promise.all([
      this.history(id, page, limit),
      this.vehiclesService.countHistory(id),
    ]);
    return toPage(items, total, page, limit);
  }

  async list(query: FleetVehiclesQueryDto): Promise<FleetVehicleResponseDto[]> {
    const vehicles = await this.vehiclesService.listFleet(query.page, query.limit);
    const blocked = await this.reservationsService.findActiveMaintenanceVehicleIds(
      vehicles
        .filter((vehicle) => vehicle.status === VehicleStatus.AVAILABLE)
        .map((vehicle) => vehicle.id),
    );
    return vehicles.map((vehicle) => this.withEffectiveStatus(vehicle, blocked));
  }

  async create(dto: CreateFleetVehicleDto, actorUserId?: string): Promise<FleetVehicleResponseDto> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        await this.branchesService.assertActive(dto.branchName, manager);
        return this.vehiclesService.createFleetVehicle(
          {
            make: dto.make,
            model: dto.model,
            registrationPlate: dto.registrationPlate,
            vin: dto.vin,
            category: dto.category,
            transmission: dto.transmission,
            fuelType: dto.fuelType,
            seats: dto.seats,
            dailyRate: dto.dailyRate,
            includedKmPerDay: dto.includedKmPerDay ?? null,
            extraKmRate: dto.extraKmRate ?? 0,
            lateReturnHourlyRate: dto.lateReturnHourlyRate ?? 0,
            depositAmount: dto.depositAmount ?? 0,
            currency: dto.currency,
            status: dto.status,
            odometerKm: dto.odometerKm,
            branchName: dto.branchName,
            latitude: dto.latitude ?? null,
            longitude: dto.longitude ?? null,
          },
          manager,
          actorUserId,
        );
      });
    } catch (error: unknown) {
      if (isUniqueConstraintViolation(error, 'idx_vehicles_registration_plate')) {
        throw new ConflictException('Vehicle registration plate already exists');
      }
      if (isUniqueConstraintViolation(error, 'idx_vehicles_vin')) {
        throw new ConflictException('Vehicle VIN already exists');
      }
      throw error;
    }
  }

  async getById(id: string): Promise<FleetVehicleResponseDto> {
    const vehicle = await this.vehiclesService.getFleetVehicleById(id);
    if (vehicle.status !== VehicleStatus.AVAILABLE) return vehicle;
    const blocked = await this.reservationsService.findActiveMaintenanceVehicleIds([id]);
    return this.withEffectiveStatus(vehicle, blocked);
  }

  private withEffectiveStatus(
    vehicle: FleetVehicleResponseDto,
    blocked: ReadonlySet<string>,
  ): FleetVehicleResponseDto {
    if (vehicle.status === VehicleStatus.AVAILABLE && blocked.has(vehicle.id)) {
      return { ...vehicle, status: VehicleStatus.MAINTENANCE };
    }
    return vehicle;
  }

  history(id: string, page = 1, limit = 100): Promise<VehicleEventResponseDto[]> {
    return this.vehiclesService.getHistory(id, page, limit);
  }

  async update(
    id: string,
    dto: UpdateFleetVehicleDto,
    actorUserId?: string,
  ): Promise<FleetVehicleResponseDto> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        // Reservation creation locks the same vehicle row before inserting a booking.
        // Lock first so the availability check and state update cannot race.
        const vehicle = await this.vehiclesService.getReservationVehicleForUpdate(manager, id);
        if (dto.odometerKm !== undefined && vehicle.status === VehicleStatus.RENTED) {
          throw new ConflictException('A rented vehicle odometer can only be updated upon return');
        }
        const registrationPlateChanged =
          dto.registrationPlate !== undefined &&
          dto.registrationPlate.trim().toUpperCase() !== vehicle.registrationPlate;
        const vinChanged = dto.vin !== undefined && dto.vin.trim().toUpperCase() !== vehicle.vin;
        if (
          (registrationPlateChanged || vinChanged) &&
          (vehicle.status === VehicleStatus.RENTED ||
            (await this.reservationsService.hasFutureConfirmedReservation(id, manager)))
        ) {
          throw new ConflictException(
            'VIN and registration plate cannot change while the vehicle has active or upcoming rentals',
          );
        }

        const characteristicsChanged =
          (dto.make !== undefined && dto.make.trim() !== vehicle.make) ||
          (dto.model !== undefined && dto.model.trim() !== vehicle.model) ||
          (dto.category !== undefined && dto.category !== vehicle.category) ||
          (dto.transmission !== undefined && dto.transmission !== vehicle.transmission) ||
          (dto.fuelType !== undefined && dto.fuelType !== vehicle.fuelType) ||
          (dto.seats !== undefined && dto.seats !== vehicle.seats);

        if (
          characteristicsChanged &&
          (vehicle.status === VehicleStatus.RENTED ||
            (await this.reservationsService.hasFutureConfirmedReservation(id, manager)))
        ) {
          throw new ConflictException(
            'Vehicle specifications cannot change during active or future bookings',
          );
        }

        if (dto.branchName !== undefined && dto.branchName.trim() !== vehicle.branchName) {
          await this.branchesService.assertActive(dto.branchName, manager);
          if (
            vehicle.status === VehicleStatus.RENTED ||
            (await this.reservationsService.hasFutureConfirmedReservation(id, manager))
          ) {
            throw new ConflictException(
              'Vehicle with active or future bookings cannot change branches',
            );
          }
        }

        if (dto.status === VehicleStatus.MAINTENANCE || dto.status === VehicleStatus.INACTIVE) {
          const hasFutureReservation = await this.reservationsService.hasFutureConfirmedReservation(
            id,
            manager,
          );
          if (hasFutureReservation) {
            throw new ConflictException('Vehicle has an active or future confirmed reservation');
          }
        }

        return this.vehiclesService.updateFleetVehicle(id, dto, manager, actorUserId);
      });
    } catch (error: unknown) {
      if (isUniqueConstraintViolation(error, 'idx_vehicles_registration_plate')) {
        throw new ConflictException('Vehicle registration plate already exists');
      }
      if (isUniqueConstraintViolation(error, 'idx_vehicles_vin')) {
        throw new ConflictException('Vehicle VIN already exists');
      }
      throw error;
    }
  }
}
