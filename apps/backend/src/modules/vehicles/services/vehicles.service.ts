import { CatalogueSummaryDto } from '../dto/catalogue-summary.dto';
import { Transactional } from '@nestjs-cls/transactional';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { loadPage, type PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { DEFAULT_PAGE, MAX_PAGE_LIMIT } from '../../../common/dto/pagination';
import { assertCoordinates } from '../../../common/validation/coordinates';
import { FleetQueryDto } from '../dto/fleet-query.dto';
import { FleetVehicleResponseDto } from '../dto/fleet-vehicle-response.dto';
import {
  PublicVehicleListItemResponseDto,
  VehicleThumbnailDto,
} from '../dto/public-vehicle-list-item.dto';
import { PublicVehicleResponseDto } from '../dto/public-vehicle-response.dto';
import { SearchVehiclesQueryDto } from '../dto/search-vehicles-query.dto';
import { VehicleEventResponseDto } from '../dto/vehicle-event-response.dto';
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
import {
  VehiclesRepository,
  type AvailabilityInterval,
  type FleetStats,
} from '../repositories/vehicles.repository';

export type { AvailabilityInterval };
import { CreateFleetVehicleInput } from '../types/create-fleet-vehicle.input';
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

export function vehicleNotFoundException(): NotFoundException {
  return new NotFoundException({ message: 'Vehicle not found', code: 'VEHICLE_NOT_FOUND' });
}

function requireNonBlank(value: string, label: string): string {
  const trimmed = value.trim();
  if (trimmed === '') {
    throw new BadRequestException(`${label} cannot be blank`);
  }
  return trimmed;
}

interface VehicleTextFields {
  readonly make?: string;
  readonly model?: string;
  readonly registrationPlate?: string;
  readonly vin?: string;
  readonly branchName?: string;
}

interface NormalizedVehicleFields {
  make?: string;
  model?: string;
  registrationPlate?: string;
  vin?: string;
  branchName?: string;
}

/** Shared normalization for vehicle text identifiers on both create and update. */
function normalizeVehicleFields(fields: VehicleTextFields): NormalizedVehicleFields {
  const normalized: NormalizedVehicleFields = {};
  if (fields.make !== undefined) normalized.make = requireNonBlank(fields.make, 'Make');
  if (fields.model !== undefined) normalized.model = requireNonBlank(fields.model, 'Model');
  if (fields.registrationPlate !== undefined) {
    normalized.registrationPlate = requireNonBlank(
      fields.registrationPlate,
      'Registration plate',
    ).toUpperCase();
  }
  if (fields.vin !== undefined) normalized.vin = normalizeVin(fields.vin);
  if (fields.branchName !== undefined) {
    normalized.branchName = requireNonBlank(fields.branchName, 'Branch name');
  }
  return normalized;
}

export type ReservationVehicleSnapshot = Readonly<
  Pick<
    Vehicle,
    | 'id'
    | 'make'
    | 'model'
    | 'category'
    | 'transmission'
    | 'fuelType'
    | 'seats'
    | 'dailyRate'
    | 'odometerKm'
    | 'currency'
    | 'status'
    | 'isActive'
    | 'branchName'
    | 'branchId'
    | 'registrationPlate'
    | 'vin'
    | 'isBookable'
  >
>;

@Injectable()
export class VehiclesService {
  constructor(
    private readonly vehiclesRepository: VehiclesRepository,
    private readonly vehicleEventsRepository: VehicleEventsRepository,
    private readonly vehicleImagesRepository: VehicleImagesRepository,
  ) {}

  getCatalogueSummary(): Promise<CatalogueSummaryDto> {
    return this.vehiclesRepository.getCatalogueSummary();
  }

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

  /** First photo of each vehicle, batched for a page of reservations. */
  async findThumbnails(vehicleIds: readonly string[]): Promise<Map<string, VehicleThumbnailDto>> {
    if (vehicleIds.length === 0) return new Map();
    const images = await this.vehicleImagesRepository.findPrimaryByVehicleIds([
      ...new Set(vehicleIds),
    ]);
    return new Map(
      images.map((image) => [image.vehicleId, { url: image.url, description: image.description }]),
    );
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
      PublicVehicleListItemResponseDto.fromEntity(vehicle, byVehicleId.get(vehicle.id) ?? null),
    );
  }

  countAvailable(query: SearchVehiclesQueryDto, interval: AvailabilityInterval): Promise<number> {
    return this.vehiclesRepository.countAvailable(query, interval);
  }

  async searchAvailable(
    query: SearchVehiclesQueryDto,
    interval: AvailabilityInterval,
  ): Promise<PublicVehicleListItemResponseDto[]> {
    return this.withThumbnails(await this.vehiclesRepository.findAvailable(query, interval));
  }

  getReservationVehicle(id: string): Promise<ReservationVehicleSnapshot> {
    return this.findVehicleOrThrow(id);
  }

  getReservationVehicleForUpdate(id: string): Promise<ReservationVehicleSnapshot> {
    return this.findVehicleForUpdateOrThrow(id);
  }

  async checkOutForRental(
    id: string,
    odometerKm: number,
    actorUserId?: string,
    pickupBranchId?: string,
  ): Promise<void> {
    const vehicle = await this.findVehicleForUpdateOrThrow(id);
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
    await this.saveWithEvent(vehicle, VehicleEventType.RENTAL_PICKUP, actorUserId);
  }

  async checkInFromRental(
    id: string,
    odometerKm: number,
    actorUserId?: string,
    returnBranch?: { readonly id: string; readonly name: string },
  ): Promise<void> {
    const vehicle = await this.findVehicleForUpdateOrThrow(id);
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
    await this.saveWithEvent(vehicle, VehicleEventType.RENTAL_RETURN, actorUserId);
  }

  async getById(id: string): Promise<PublicVehicleResponseDto> {
    const vehicle = await this.vehiclesRepository.findPublicById(id);
    if (vehicle === null) throw vehicleNotFoundException();
    return PublicVehicleResponseDto.fromEntity(vehicle);
  }

  async getFleetVehicleById(id: string): Promise<FleetVehicleResponseDto> {
    return FleetVehicleResponseDto.fromEntity(await this.findVehicleOrThrow(id));
  }

  async listFleet(
    page: number,
    limit: number,
    includeTotal = true,
    filter: Pick<FleetQueryDto, 'query' | 'branch' | 'status'> = {},
  ): Promise<FleetVehicleResponseDto[]> {
    const vehicles = await this.vehiclesRepository.findFleet(page, limit, includeTotal, filter);
    return vehicles.map(FleetVehicleResponseDto.fromEntity);
  }

  countFleet(filter: Pick<FleetQueryDto, 'query' | 'branch' | 'status'> = {}): Promise<number> {
    return this.vehiclesRepository.countFleet(filter);
  }

  async listFleetMap(query: FleetQueryDto): Promise<FleetVehicleResponseDto[]> {
    return (await this.vehiclesRepository.findFleetMap(query)).map(
      FleetVehicleResponseDto.fromEntity,
    );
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
      ...normalizeVehicleFields(input),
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
    const vehicle = await this.findVehicleForUpdateOrThrow(id);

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

    Object.assign(vehicle, normalizeVehicleFields(update));
    if (update.category !== undefined) vehicle.category = update.category;
    if (update.transmission !== undefined) vehicle.transmission = update.transmission;
    if (update.fuelType !== undefined) vehicle.fuelType = update.fuelType;
    if (update.seats !== undefined) vehicle.seats = update.seats;
    if (update.dailyRate !== undefined) vehicle.dailyRate = update.dailyRate;
    if (update.latitude !== undefined) vehicle.latitude = update.latitude;
    if (update.longitude !== undefined) vehicle.longitude = update.longitude;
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
    assertCoordinates(vehicle.latitude, vehicle.longitude);
    vehicle.updatedAt = new Date();

    const saved = await this.saveWithEvent(vehicle, VehicleEventType.FLEET_UPDATED, actorUserId);
    return FleetVehicleResponseDto.fromEntity(saved);
  }

  async getHistory(
    id: string,
    page = DEFAULT_PAGE,
    limit = MAX_PAGE_LIMIT,
    includeTotal = true,
  ): Promise<VehicleEventResponseDto[]> {
    await this.findVehicleOrThrow(id);
    const events = await this.vehicleEventsRepository.findByVehicleId(
      id,
      page,
      limit,
      includeTotal,
    );
    return events.map(VehicleEventResponseDto.fromEntity);
  }

  private async findVehicleOrThrow(id: string): Promise<Vehicle> {
    const vehicle = await this.vehiclesRepository.findById(id);
    if (vehicle === null) throw vehicleNotFoundException();
    return vehicle;
  }

  private async findVehicleForUpdateOrThrow(id: string): Promise<Vehicle> {
    const vehicle = await this.vehiclesRepository.findByIdForUpdate(id);
    if (vehicle === null) throw vehicleNotFoundException();
    return vehicle;
  }

  @Transactional()
  private async persistFleetVehicle(
    vehicle: ReturnType<VehiclesRepository['create']>,
    actorUserId?: string,
  ): Promise<FleetVehicleResponseDto> {
    const saved = await this.saveWithEvent(vehicle, VehicleEventType.VEHICLE_CREATED, actorUserId);
    return FleetVehicleResponseDto.fromEntity(saved);
  }

  private async saveWithEvent(
    vehicle: Vehicle,
    eventType: VehicleEventType,
    actorUserId?: string,
  ): Promise<Vehicle> {
    const saved = await this.vehiclesRepository.save(vehicle);
    await this.vehicleEventsRepository.record(saved, eventType, undefined, actorUserId);
    return saved;
  }
}
