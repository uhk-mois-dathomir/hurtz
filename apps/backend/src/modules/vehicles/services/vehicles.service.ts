import { PaginatedResponseDto, toPage } from '../../../common/dto/paginated-response.dto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

import { CreateFleetVehicleInput } from '../types/create-fleet-vehicle.input';
import { FleetVehicleResponseDto } from '../dto/fleet-vehicle-response.dto';
import { VehicleEventResponseDto } from '../dto/vehicle-event-response.dto';
import { PublicVehicleResponseDto } from '../dto/public-vehicle-response.dto';
import { SearchVehiclesQueryDto } from '../dto/search-vehicles-query.dto';
import { VehicleEventType } from '../entities/vehicle-event.entity';
import { FuelType, Transmission, VehicleCategory, VehicleStatus } from '../entities/vehicle.entity';
import { VehicleEventsRepository } from '../repositories/vehicle-events.repository';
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
  readonly includedKmPerDay?: number | null;
  readonly extraKmRate?: number;
  readonly lateReturnHourlyRate?: number;
  readonly depositAmount?: number;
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
  readonly includedKmPerDay: number | null;
  readonly extraKmRate: number;
  readonly lateReturnHourlyRate: number;
  readonly depositAmount: number;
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
    private readonly dataSource: DataSource,
  ) {}

  async searchPage(
    query: SearchVehiclesQueryDto,
  ): Promise<PaginatedResponseDto<PublicVehicleResponseDto>> {
    const [items, total] = await Promise.all([
      this.search(query),
      this.vehiclesRepository.countSearch(query),
    ]);
    return toPage(items, total, query.page, query.limit);
  }

  async search(query: SearchVehiclesQueryDto): Promise<PublicVehicleResponseDto[]> {
    const vehicles = await this.vehiclesRepository.search(query);
    return vehicles.map(PublicVehicleResponseDto.fromEntity);
  }

  countAvailable(query: SearchVehiclesQueryDto, startAt: Date, endAt: Date): Promise<number> {
    return this.vehiclesRepository.countAvailable(query, startAt, endAt);
  }

  async searchAvailable(
    query: SearchVehiclesQueryDto,
    startAt: Date,
    endAt: Date,
  ): Promise<PublicVehicleResponseDto[]> {
    return (await this.vehiclesRepository.findAvailable(query, startAt, endAt)).map(
      PublicVehicleResponseDto.fromEntity,
    );
  }

  async getReservationVehicleForUpdate(
    manager: EntityManager,
    id: string,
  ): Promise<ReservationVehicleSnapshot> {
    const vehicle = await this.vehiclesRepository.findByIdForUpdate(manager, id);
    if (vehicle === null) {
      throw new NotFoundException('Vehicle not found');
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
      includedKmPerDay: vehicle.includedKmPerDay,
      extraKmRate: vehicle.extraKmRate,
      lateReturnHourlyRate: vehicle.lateReturnHourlyRate,
      depositAmount: vehicle.depositAmount,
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
    manager: EntityManager,
    id: string,
    odometerKm: number,
    actorUserId?: string,
    pickupBranchId?: string,
  ): Promise<void> {
    const vehicle = await this.vehiclesRepository.findByIdForUpdate(manager, id);
    if (vehicle === null) {
      throw new NotFoundException('Vehicle not found');
    }
    if (!vehicle.isActive || vehicle.status !== VehicleStatus.AVAILABLE) {
      throw new ConflictException('Vehicle is not available for pick-up');
    }
    if (pickupBranchId !== undefined && pickupBranchId !== vehicle.branchId) {
      throw new ConflictException('Vehicle is not at the reserved pick-up branch');
    }
    if (odometerKm < vehicle.odometerKm) {
      throw new BadRequestException('Pick-up odometer cannot decrease');
    }

    vehicle.odometerKm = odometerKm;
    vehicle.status = VehicleStatus.RENTED;
    vehicle.updatedAt = new Date();
    await this.vehiclesRepository.saveWithManager(manager, vehicle);
    await this.vehicleEventsRepository.recordWithManager(
      manager,
      vehicle,
      VehicleEventType.RENTAL_PICKUP,
      undefined,
      actorUserId,
    );
  }

  async checkInFromRental(
    manager: EntityManager,
    id: string,
    odometerKm: number,
    actorUserId?: string,
    returnBranch?: { readonly id: string; readonly name: string },
  ): Promise<void> {
    const vehicle = await this.vehiclesRepository.findByIdForUpdate(manager, id);
    if (vehicle === null) {
      throw new NotFoundException('Vehicle not found');
    }
    if (vehicle.status !== VehicleStatus.RENTED) {
      throw new ConflictException('Vehicle is not currently rented');
    }
    if (odometerKm < vehicle.odometerKm) {
      throw new BadRequestException('Return odometer cannot decrease');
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
    await this.vehiclesRepository.saveWithManager(manager, vehicle);
    await this.vehicleEventsRepository.recordWithManager(
      manager,
      vehicle,
      VehicleEventType.RENTAL_RETURN,
      undefined,
      actorUserId,
    );
  }

  async getById(id: string): Promise<PublicVehicleResponseDto> {
    const vehicle = await this.vehiclesRepository.findPublicById(id);
    if (vehicle === null) {
      throw new NotFoundException('Vehicle not found');
    }
    return PublicVehicleResponseDto.fromEntity(vehicle);
  }

  async getFleetVehicleById(id: string): Promise<FleetVehicleResponseDto> {
    const vehicle = await this.vehiclesRepository.findById(id);
    if (vehicle === null) {
      throw new NotFoundException('Vehicle not found');
    }
    return FleetVehicleResponseDto.fromEntity(vehicle);
  }

  async listFleet(page: number, limit: number): Promise<FleetVehicleResponseDto[]> {
    const vehicles = await this.vehiclesRepository.findFleet(page, limit);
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
    manager?: EntityManager,
    actorUserId?: string,
  ): Promise<FleetVehicleResponseDto> {
    assertCoordinates(input.latitude, input.longitude);
    const now = new Date();
    const vehicle = this.vehiclesRepository.create({
      ...input,
      includedKmPerDay: input.includedKmPerDay ?? null,
      extraKmRate: input.extraKmRate ?? 0,
      lateReturnHourlyRate: input.lateReturnHourlyRate ?? 0,
      depositAmount: input.depositAmount ?? 0,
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

    const save = async (transactionManager: EntityManager): Promise<FleetVehicleResponseDto> => {
      const saved = await this.vehiclesRepository.saveWithManager(transactionManager, vehicle);
      await this.vehicleEventsRepository.recordWithManager(
        transactionManager,
        saved,
        VehicleEventType.VEHICLE_CREATED,
        undefined,
        actorUserId,
      );
      return FleetVehicleResponseDto.fromEntity(saved);
    };
    return manager === undefined ? this.dataSource.transaction(save) : save(manager);
  }

  async updateFleetVehicle(
    id: string,
    update: FleetVehicleUpdate,
    manager?: EntityManager,
    actorUserId?: string,
  ): Promise<FleetVehicleResponseDto> {
    if (manager !== undefined) {
      return this.updateFleetVehicleWithManager(manager, id, update, actorUserId);
    }
    return this.dataSource.transaction((transactionManager) =>
      this.updateFleetVehicleWithManager(transactionManager, id, update, actorUserId),
    );
  }

  private async updateFleetVehicleWithManager(
    manager: EntityManager,
    id: string,
    update: FleetVehicleUpdate,
    actorUserId?: string,
  ): Promise<FleetVehicleResponseDto> {
    const vehicle = await this.vehiclesRepository.findByIdForUpdate(manager, id);
    if (vehicle === null) {
      throw new NotFoundException('Vehicle not found');
    }

    if (
      update.status !== undefined &&
      update.status !== vehicle.status &&
      (update.status === VehicleStatus.RENTED || vehicle.status === VehicleStatus.RENTED)
    ) {
      throw new ConflictException('RENTED status is managed by reservation pick-up and return');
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
    if (update.includedKmPerDay !== undefined) vehicle.includedKmPerDay = update.includedKmPerDay;
    if (update.extraKmRate !== undefined) vehicle.extraKmRate = update.extraKmRate;
    if (update.lateReturnHourlyRate !== undefined)
      vehicle.lateReturnHourlyRate = update.lateReturnHourlyRate;
    if (update.depositAmount !== undefined) vehicle.depositAmount = update.depositAmount;
    if (update.branchName !== undefined) {
      vehicle.branchName = requireNonBlank(update.branchName, 'Branch name');
    }
    if (update.odometerKm !== undefined) {
      if (update.odometerKm < vehicle.odometerKm) {
        throw new BadRequestException('Odometer cannot decrease');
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

    const saved = await this.vehiclesRepository.saveWithManager(manager, vehicle);
    await this.vehicleEventsRepository.recordWithManager(
      manager,
      saved,
      VehicleEventType.FLEET_UPDATED,
      undefined,
      actorUserId,
    );
    return FleetVehicleResponseDto.fromEntity(saved);
  }

  async getHistory(id: string, page = 1, limit = 100): Promise<VehicleEventResponseDto[]> {
    if ((await this.vehiclesRepository.findById(id)) === null) {
      throw new NotFoundException('Vehicle not found');
    }
    const events = await this.vehicleEventsRepository.findByVehicleId(id, page, limit);
    return events.map(VehicleEventResponseDto.fromEntity);
  }
}
