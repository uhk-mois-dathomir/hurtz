import { Transactional } from '@nestjs-cls/transactional';
import { loadPage, type PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { CreateFleetVehicleInput } from '../types/create-fleet-vehicle.input';
import { FleetVehicleResponseDto } from '../dto/fleet-vehicle-response.dto';
import { VehicleEventResponseDto } from '../dto/vehicle-event-response.dto';
import { PublicVehicleListItemResponseDto } from '../dto/public-vehicle-list-item.dto';
import { PublicVehicleResponseDto } from '../dto/public-vehicle-response.dto';
import { SearchVehiclesQueryDto } from '../dto/search-vehicles-query.dto';
import { VehicleEventType } from '../entities/vehicle-event.entity';
import {
  FuelType,
  Transmission,
  Vehicle,
  VehicleCategory,
  VehicleStatus,
} from '../entities/vehicle.entity';
import { VehicleEventsRepository } from '../repositories/vehicle-events.repository';
import { VehicleImagesRepository } from '../repositories/vehicle-images.repository';
import { VehiclesRepository, type FleetStats } from '../repositories/vehicles.repository';
import { assertCoordinates } from '../../../common/validation/coordinates';

import { normalizeVin } from '../validation/vin';

export interface FleetVehicleUpdate {
  readonly make?: string;
  readonly model?: string;
  readonly registrationPlate?: string;
  readonly vin?: string;
  readonly category?: VehicleCategory;
  readonly transmission?: Transmission;
  readonly fuelType?: FuelType;
  readonly seats?: number;
  readonly dailyRate?: number;
  readonly branchName?: string;
  readonly odometerKm?: number;
  readonly status?: VehicleStatus;
  readonly latitude?: number;
  readonly longitude?: number;
}

function requireNonBlank(value: string, label: string): string {
  const trimmed = value.trim();
  if (trimmed === '') {
    throw new BadRequestException(`${label} cannot be blank`);
  }
  return trimmed;
}

export interface ReservationVehicleSnapshot {
  readonly branchId: string;
  readonly id: string;
  readonly make: string;
  readonly model: string;
  readonly category: VehicleCategory;
  readonly transmission: Transmission;
  readonly fuelType: FuelType;
  readonly seats: number;
  readonly dailyRate: number;
  readonly odometerKm: number;
  readonly currency: string;
  readonly status: VehicleStatus;
  readonly isActive: boolean;
  readonly branchName: string;
  readonly registrationPlate: string;
  readonly vin: string | null;
}

@Injectable()
export class VehiclesService {
  constructor(
    private readonly vehiclesRepository: VehiclesRepository,
    private readonly vehicleEventsRepository: VehicleEventsRepository,
    private readonly vehicleImagesRepository: VehicleImagesRepository,
  ) {}

  async searchPage(
    query: SearchVehiclesQueryDto,
  ): Promise<PaginatedResponseDto<PublicVehicleListItemResponseDto>> {
    return loadPage(
      () => this.search(query),
      () => this.vehiclesRepository.countSearch(query),
      query.page,
      query.limit,
      query.includeTotal,
    );
  }

  async search(query: SearchVehiclesQueryDto): Promise<PublicVehicleListItemResponseDto[]> {
    return this.withThumbnails(await this.vehiclesRepository.search(query));
  }

  /** One extra query for the whole page keeps catalog listings free of per-card photo requests. */
  private async withThumbnails(
    vehicles: readonly Vehicle[],
  ): Promise<PublicVehicleListItemResponseDto[]> {
    if (vehicles.length === 0) return [];
    const thumbnails = await this.vehicleImagesRepository.findPrimaryByVehicleIds(
      vehicles.map((vehicle) => vehicle.id),
    );
    const byVehicleId = new Map(thumbnails.map((image) => [image.vehicleId, image]));
    return vehicles.map((vehicle) =>
      PublicVehicleListItemResponseDto.fromVehicle(vehicle, byVehicleId.get(vehicle.id) ?? null),
    );
  }

  countAvailable(query: SearchVehiclesQueryDto, startAt: Date, endAt: Date): Promise<number> {
    return this.vehiclesRepository.countAvailable(query, startAt, endAt);
  }

  async searchAvailable(
    query: SearchVehiclesQueryDto,
    startAt: Date,
    endAt: Date,
  ): Promise<PublicVehicleListItemResponseDto[]> {
    return this.withThumbnails(await this.vehiclesRepository.findAvailable(query, startAt, endAt));
  }

  async getReservationVehicle(id: string): Promise<ReservationVehicleSnapshot> {
    const vehicle = await this.vehiclesRepository.findById(id);
    if (vehicle === null)
      throw new NotFoundException({ message: 'Vehicle not found', code: 'VEHICLE_NOT_FOUND' });
    return vehicle;
  }

  async getReservationVehicleForUpdate(id: string): Promise<ReservationVehicleSnapshot> {
    const vehicle = await this.vehiclesRepository.findByIdForUpdate(id);
    if (vehicle === null) {
      throw new NotFoundException({ message: 'Vehicle not found', code: 'VEHICLE_NOT_FOUND' });
    }
    return {
      id: vehicle.id,
      make: vehicle.make,
      model: vehicle.model,
      category: vehicle.category,
      transmission: vehicle.transmission,
      fuelType: vehicle.fuelType,
      seats: vehicle.seats,
      dailyRate: vehicle.dailyRate,
      odometerKm: vehicle.odometerKm,
      currency: vehicle.currency,
      status: vehicle.status,
      isActive: vehicle.isActive,
      branchName: vehicle.branchName,
      branchId: vehicle.branchId,
      registrationPlate: vehicle.registrationPlate,
      vin: vehicle.vin,
    };
  }

  async checkOutForRental(
    id: string,
    odometerKm: number,
    actorUserId?: string,
    pickupBranchId?: string,
  ): Promise<void> {
    const vehicle = await this.vehiclesRepository.findByIdForUpdate(id);
    if (vehicle === null) {
      throw new NotFoundException({ message: 'Vehicle not found', code: 'VEHICLE_NOT_FOUND' });
    }
    if (!vehicle.isActive || vehicle.status !== VehicleStatus.AVAILABLE) {
      throw new ConflictException({
        message: 'Vehicle is not ready for pickup. Check its status.',
        code: 'VEHICLE_NOT_READY_FOR_PICKUP',
      });
    }
    if (pickupBranchId !== undefined && pickupBranchId !== vehicle.branchId) {
      throw new ConflictException({
        message: 'Vehicle is not at the scheduled pickup branch.',
        code: 'VEHICLE_WRONG_PICKUP_BRANCH',
      });
    }
    if (odometerKm < vehicle.odometerKm) {
      throw new BadRequestException({
        message: 'Pickup odometer cannot be lower than the last recorded reading.',
        code: 'VEHICLE_PICKUP_ODOMETER_DECREASE',
      });
    }

    vehicle.odometerKm = odometerKm;
    vehicle.status = VehicleStatus.RENTED;
    vehicle.updatedAt = new Date();
    await this.vehiclesRepository.save(vehicle);
    await this.vehicleEventsRepository.record(
      vehicle,
      VehicleEventType.RENTAL_PICKUP,
      undefined,
      actorUserId,
    );
  }

  async checkInFromRental(
    id: string,
    odometerKm: number,
    actorUserId?: string,
    returnBranch?: { readonly id: string; readonly name: string },
  ): Promise<void> {
    const vehicle = await this.vehiclesRepository.findByIdForUpdate(id);
    if (vehicle === null) {
      throw new NotFoundException({ message: 'Vehicle not found', code: 'VEHICLE_NOT_FOUND' });
    }
    if (vehicle.status !== VehicleStatus.RENTED) {
      throw new ConflictException({
        message: 'Vehicle is not currently rented.',
        code: 'VEHICLE_NOT_RENTED',
      });
    }
    if (odometerKm < vehicle.odometerKm) {
      throw new BadRequestException({
        message: 'Return odometer cannot be lower than the last recorded reading.',
        code: 'VEHICLE_RETURN_ODOMETER_DECREASE',
      });
    }

    if (returnBranch !== undefined && returnBranch.id !== vehicle.branchId) {
      vehicle.branchName = returnBranch.name;
      vehicle.branchId = returnBranch.id;
      vehicle.latitude = null;
      vehicle.longitude = null;
    }
    vehicle.odometerKm = odometerKm;
    vehicle.status = VehicleStatus.AVAILABLE;
    vehicle.isActive = true;
    vehicle.updatedAt = new Date();
    await this.vehiclesRepository.save(vehicle);
    await this.vehicleEventsRepository.record(
      vehicle,
      VehicleEventType.RENTAL_RETURN,
      undefined,
      actorUserId,
    );
  }

  async getById(id: string): Promise<PublicVehicleResponseDto> {
    const vehicle = await this.vehiclesRepository.findPublicById(id);
    if (vehicle === null) {
      throw new NotFoundException({ message: 'Vehicle not found', code: 'VEHICLE_NOT_FOUND' });
    }
    return PublicVehicleResponseDto.fromEntity(vehicle);
  }

  async getFleetVehicleById(id: string): Promise<FleetVehicleResponseDto> {
    const vehicle = await this.vehiclesRepository.findById(id);
    if (vehicle === null) {
      throw new NotFoundException({ message: 'Vehicle not found', code: 'VEHICLE_NOT_FOUND' });
    }
    return FleetVehicleResponseDto.fromEntity(vehicle);
  }

  async listFleet(
    page: number,
    limit: number,
    includeTotal = true,
  ): Promise<FleetVehicleResponseDto[]> {
    const vehicles = await this.vehiclesRepository.findFleet(page, limit, includeTotal);
    return vehicles.map(FleetVehicleResponseDto.fromEntity);
  }

  countFleet(): Promise<number> {
    return this.vehiclesRepository.countFleet();
  }

  countHistory(id: string): Promise<number> {
    return this.vehicleEventsRepository.countByVehicleId(id);
  }

  getFleetStats(): Promise<FleetStats> {
    return this.vehiclesRepository.getFleetStats();
  }

  findBranchNames(): Promise<string[]> {
    return this.vehiclesRepository.findBranchNames();
  }

  async createFleetVehicle(
    input: CreateFleetVehicleInput,
    actorUserId?: string,
  ): Promise<FleetVehicleResponseDto> {
    assertCoordinates(input.latitude, input.longitude);
    const now = new Date();
    const vehicle = this.vehiclesRepository.create({
      ...input,
      make: requireNonBlank(input.make, 'Make'),
      model: requireNonBlank(input.model, 'Model'),
      registrationPlate: requireNonBlank(
        input.registrationPlate,
        'Registration plate',
      ).toUpperCase(),
      vin: normalizeVin(input.vin),
      branchName: requireNonBlank(input.branchName, 'Branch name'),
    });
    vehicle.createdAt = now;
    vehicle.updatedAt = now;

    return this.persistFleetVehicle(vehicle, actorUserId);
  }

  @Transactional()
  async updateFleetVehicle(
    id: string,
    update: FleetVehicleUpdate,
    actorUserId?: string,
  ): Promise<FleetVehicleResponseDto> {
    const vehicle = await this.vehiclesRepository.findByIdForUpdate(id);
    if (vehicle === null) {
      throw new NotFoundException({ message: 'Vehicle not found', code: 'VEHICLE_NOT_FOUND' });
    }

    if (
      update.status !== undefined &&
      update.status !== vehicle.status &&
      (update.status === VehicleStatus.RENTED || vehicle.status === VehicleStatus.RENTED)
    ) {
      throw new ConflictException({
        message:
          'Rental status is managed through vehicle pickup and return; it cannot be changed manually.',
        code: 'VEHICLE_RENTAL_STATUS_LOCKED',
      });
    }

    if (update.make !== undefined) vehicle.make = requireNonBlank(update.make, 'Make');
    if (update.model !== undefined) vehicle.model = requireNonBlank(update.model, 'Model');
    if (update.registrationPlate !== undefined)
      vehicle.registrationPlate = requireNonBlank(
        update.registrationPlate,
        'Registration plate',
      ).toUpperCase();
    if (update.vin !== undefined) vehicle.vin = normalizeVin(update.vin);
    if (update.category !== undefined) vehicle.category = update.category;
    if (update.transmission !== undefined) vehicle.transmission = update.transmission;
    if (update.fuelType !== undefined) vehicle.fuelType = update.fuelType;
    if (update.seats !== undefined) vehicle.seats = update.seats;
    if (update.dailyRate !== undefined) vehicle.dailyRate = update.dailyRate;
    if (update.branchName !== undefined) {
      vehicle.branchName = requireNonBlank(update.branchName, 'Branch name');
    }
    if (update.odometerKm !== undefined) {
      if (update.odometerKm < vehicle.odometerKm) {
        throw new BadRequestException({
          message: 'The odometer reading cannot be lower than the previously recorded value.',
          code: 'VEHICLE_ODOMETER_DECREASE',
        });
      }
      vehicle.odometerKm = update.odometerKm;
    }
    if (update.status !== undefined) {
      vehicle.status = update.status;
      vehicle.isActive = update.status !== VehicleStatus.INACTIVE;
    }
    if (update.latitude !== undefined) {
      vehicle.latitude = update.latitude;
    }
    if (update.longitude !== undefined) {
      vehicle.longitude = update.longitude;
    }
    assertCoordinates(vehicle.latitude, vehicle.longitude);
    vehicle.updatedAt = new Date();

    const saved = await this.vehiclesRepository.save(vehicle);
    await this.vehicleEventsRepository.record(
      saved,
      VehicleEventType.FLEET_UPDATED,
      undefined,
      actorUserId,
    );
    return FleetVehicleResponseDto.fromEntity(saved);
  }

  async getHistory(id: string, page = 1, limit = 100): Promise<VehicleEventResponseDto[]> {
    if ((await this.vehiclesRepository.findById(id)) === null) {
      throw new NotFoundException({ message: 'Vehicle not found', code: 'VEHICLE_NOT_FOUND' });
    }
    const events = await this.vehicleEventsRepository.findByVehicleId(id, page, limit);
    return events.map(VehicleEventResponseDto.fromEntity);
  }

  @Transactional()
  private async persistFleetVehicle(
    vehicle: ReturnType<VehiclesRepository['create']>,
    actorUserId?: string,
  ): Promise<FleetVehicleResponseDto> {
    const saved = await this.vehiclesRepository.save(vehicle);
    await this.vehicleEventsRepository.record(
      saved,
      VehicleEventType.VEHICLE_CREATED,
      undefined,
      actorUserId,
    );
    return FleetVehicleResponseDto.fromEntity(saved);
  }
}
