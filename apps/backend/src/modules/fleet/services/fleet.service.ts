import { Transactional } from '@nestjs-cls/transactional';
import { ConflictException, Injectable } from '@nestjs/common';

import { isUniqueConstraintViolation } from '../../../common/database/postgres-errors';
import { loadPage, type PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { DEFAULT_PAGE, MAX_PAGE_LIMIT } from '../../../common/dto/pagination';
import { FleetQueryDto } from '../../vehicles/dto/fleet-query.dto';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { BranchesService } from '../../branches/services/branches.service';
import { ReservationsService } from '../../reservations/services/reservations.service';
import { VehicleBlocksService } from '../../reservations/services/vehicle-blocks.service';
import { FleetVehicleResponseDto } from '../../vehicles/dto/fleet-vehicle-response.dto';
import { VehicleEventResponseDto } from '../../vehicles/dto/vehicle-event-response.dto';
import { VehicleStatus } from '../../vehicles/entities/vehicle.entity';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { CreateFleetVehicleDto } from '../dto/create-fleet-vehicle.dto';
import { UpdateFleetVehicleDto } from '../dto/update-fleet-vehicle.dto';

function rethrowVehicleUniqueConflict(error: unknown): never {
  if (isUniqueConstraintViolation(error, 'idx_vehicles_registration_plate')) {
    throw new ConflictException({
      message: 'A vehicle with this registration plate already exists.',
      code: 'VEHICLE_PLATE_EXISTS',
    });
  }
  if (isUniqueConstraintViolation(error, 'idx_vehicles_vin')) {
    throw new ConflictException({
      message: 'A vehicle with this VIN already exists.',
      code: 'VEHICLE_VIN_EXISTS',
    });
  }
  throw error;
}

@Injectable()
export class FleetService {
  constructor(
    private readonly vehiclesService: VehiclesService,
    private readonly reservationsService: ReservationsService,
    private readonly vehicleBlocksService: VehicleBlocksService,
    private readonly branchesService: BranchesService,
    private readonly auditService: AuditService,
  ) {}

  async listPage(query: FleetQueryDto): Promise<PaginatedResponseDto<FleetVehicleResponseDto>> {
    return loadPage(
      () => this.list(query),
      () => this.vehiclesService.countFleet(query),
      query.page,
      query.limit,
      query.includeTotal,
    );
  }

  async historyPage(
    id: string,
    page: number,
    limit: number,
    includeTotal = true,
  ): Promise<PaginatedResponseDto<VehicleEventResponseDto>> {
    return loadPage(
      () => this.history(id, page, limit, includeTotal),
      () => this.vehiclesService.countHistory(id),
      page,
      limit,
      includeTotal,
    );
  }

  async list(query: FleetQueryDto): Promise<FleetVehicleResponseDto[]> {
    const vehicles = await this.vehiclesService.listFleet(
      query.page,
      query.limit,
      query.includeTotal,
      query,
    );
    const blocked = await this.vehicleBlocksService.findActiveMaintenanceVehicleIds(
      vehicles
        .filter((vehicle) => vehicle.status === VehicleStatus.AVAILABLE)
        .map((vehicle) => vehicle.id),
    );
    return vehicles.map((vehicle) => this.withEffectiveStatus(vehicle, blocked));
  }

  async map(query: FleetQueryDto): Promise<FleetVehicleResponseDto[]> {
    const vehicles = await this.vehiclesService.listFleetMap(query);
    const blocked = await this.vehicleBlocksService.findActiveMaintenanceVehicleIds(
      vehicles.map((vehicle) => vehicle.id),
    );
    return vehicles.map((vehicle) => this.withEffectiveStatus(vehicle, blocked));
  }

  async create(dto: CreateFleetVehicleDto, actorUserId?: string): Promise<FleetVehicleResponseDto> {
    try {
      return await this.createVehicle(dto, actorUserId);
    } catch (error: unknown) {
      rethrowVehicleUniqueConflict(error);
    }
  }

  async getById(id: string): Promise<FleetVehicleResponseDto> {
    const vehicle = await this.vehiclesService.getFleetVehicleById(id);
    if (vehicle.status !== VehicleStatus.AVAILABLE) return vehicle;
    const blocked = await this.vehicleBlocksService.findActiveMaintenanceVehicleIds([id]);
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

  history(
    id: string,
    page = DEFAULT_PAGE,
    limit = MAX_PAGE_LIMIT,
    includeTotal = true,
  ): Promise<VehicleEventResponseDto[]> {
    return this.vehiclesService.getHistory(id, page, limit, includeTotal);
  }

  async update(
    id: string,
    dto: UpdateFleetVehicleDto,
    actorUserId?: string,
    source: AuditSource = AuditSource.REST,
  ): Promise<FleetVehicleResponseDto> {
    try {
      return await this.updateVehicle(id, dto, actorUserId, source);
    } catch (error: unknown) {
      rethrowVehicleUniqueConflict(error);
    }
  }

  @Transactional()
  private async createVehicle(
    dto: CreateFleetVehicleDto,
    actorUserId?: string,
  ): Promise<FleetVehicleResponseDto> {
    const branch = await this.branchesService.getActiveByName(dto.branchName);
    const hasExplicitCoordinates = dto.latitude !== undefined || dto.longitude !== undefined;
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
        currency: dto.currency,
        status: dto.status,
        odometerKm: dto.odometerKm,
        branchName: branch.name,
        latitude: hasExplicitCoordinates ? (dto.latitude ?? null) : branch.latitude,
        longitude: hasExplicitCoordinates ? (dto.longitude ?? null) : branch.longitude,
      },
      actorUserId,
    );
  }

  @Transactional()
  private async updateVehicle(
    id: string,
    dto: UpdateFleetVehicleDto,
    actorUserId: string | undefined,
    source: AuditSource,
  ): Promise<FleetVehicleResponseDto> {
    // Reservation creation locks the same vehicle row before inserting a booking.
    // Lock first so the availability check and state update cannot race.
    const vehicle = await this.vehiclesService.getReservationVehicleForUpdate(id);
    if (dto.odometerKm !== undefined && vehicle.status === VehicleStatus.RENTED) {
      throw new ConflictException({
        message: 'Update the odometer when returning the currently rented vehicle.',
        code: 'VEHICLE_ODOMETER_LOCKED',
      });
    }

    // Lazily query upcoming reservations at most once across all guarded field checks.
    let futureReservationCheck: Promise<boolean> | undefined;
    const hasFutureReservation = (): Promise<boolean> =>
      (futureReservationCheck ??= this.reservationsService.hasFutureConfirmedReservation(id));
    const hasActiveOrUpcomingBookings = async (): Promise<boolean> =>
      vehicle.status === VehicleStatus.RENTED || (await hasFutureReservation());

    const identifiersChanged =
      (dto.registrationPlate !== undefined &&
        dto.registrationPlate.trim().toUpperCase() !== vehicle.registrationPlate) ||
      (dto.vin !== undefined && dto.vin.trim().toUpperCase() !== vehicle.vin);
    if (identifiersChanged && (await hasActiveOrUpcomingBookings())) {
      throw new ConflictException({
        message:
          'VIN and registration plate cannot change while the vehicle has active or upcoming rentals',
        code: 'FLEET_IDENTIFIERS_LOCKED',
      });
    }

    const characteristicsChanged =
      (dto.make !== undefined && dto.make.trim() !== vehicle.make) ||
      (dto.model !== undefined && dto.model.trim() !== vehicle.model) ||
      (dto.category !== undefined && dto.category !== vehicle.category) ||
      (dto.transmission !== undefined && dto.transmission !== vehicle.transmission) ||
      (dto.fuelType !== undefined && dto.fuelType !== vehicle.fuelType) ||
      (dto.seats !== undefined && dto.seats !== vehicle.seats);
    if (characteristicsChanged && (await hasActiveOrUpcomingBookings())) {
      throw new ConflictException({
        message: 'Vehicle specifications cannot change during active or future bookings',
        code: 'FLEET_SPECIFICATIONS_LOCKED',
      });
    }

    if (dto.branchName !== undefined && dto.branchName.trim() !== vehicle.branchName) {
      await this.branchesService.assertActive(dto.branchName);
      if (await hasActiveOrUpcomingBookings()) {
        throw new ConflictException({
          message: 'Vehicle with active or future bookings cannot change branches',
          code: 'FLEET_BRANCH_LOCKED',
        });
      }
    }

    if (
      (dto.status === VehicleStatus.MAINTENANCE || dto.status === VehicleStatus.INACTIVE) &&
      (await hasFutureReservation())
    ) {
      throw new ConflictException({
        message: 'Vehicle has an active or future confirmed reservation',
        code: 'FLEET_HAS_ACTIVE_RESERVATIONS',
      });
    }

    const updated = await this.vehiclesService.updateFleetVehicle(id, dto, actorUserId);
    if (actorUserId !== undefined) {
      await this.auditService.record({
        actorUserId,
        source,
        action: 'update_fleet_vehicle',
        entityType: 'vehicle',
        entityId: id,
        metadata: { fields: Object.keys(dto) },
      });
    }
    return updated;
  }
}
