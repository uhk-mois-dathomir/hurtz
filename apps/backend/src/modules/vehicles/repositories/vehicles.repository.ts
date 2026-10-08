import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';

import { CreateFleetVehicleInput } from '../dto/create-fleet-vehicle.input';
import { SearchVehiclesQueryDto } from '../dto/search-vehicles-query.dto';
import { Vehicle, VehicleStatus } from '../entities/vehicle.entity';

const VEHICLE_SELECT = [
  'vehicle.id',
  'vehicle.make',
  'vehicle.model',
  'vehicle.registrationPlate',
  'vehicle.vin',
  'vehicle.category',
  'vehicle.transmission',
  'vehicle.fuelType',
  'vehicle.seats',
  'vehicle.dailyRate',
  'vehicle.currency',
  'vehicle.status',
  'vehicle.isActive',
  'vehicle.odometerKm',
  'vehicle.branchName',
  'vehicle.latitude',
  'vehicle.longitude',
  'vehicle.createdAt',
  'vehicle.updatedAt',
] as const;

export interface FleetStats {
  readonly totalVehicles: number;
  readonly availableVehicles: number;
  readonly rentedVehicles: number;
  readonly maintenanceVehicles: number;
  readonly inactiveVehicles: number;
}

@Injectable()
export class VehiclesRepository {
  constructor(
    @InjectRepository(Vehicle)
    private readonly repository: Repository<Vehicle>,
  ) {}

  async countSearch(query: SearchVehiclesQueryDto): Promise<number> {
    const countQuery = { ...query, page: 1, limit: 1 };
    const qb = this.repository.createQueryBuilder('vehicle')
      .where('vehicle.isActive = true')
      .andWhere('vehicle.status NOT IN (:...statuses)', { statuses: [VehicleStatus.INACTIVE, VehicleStatus.MAINTENANCE] })
      .andWhere('EXISTS (SELECT 1 FROM branches branch WHERE branch.name = vehicle."branchName" AND branch."isActive" = true)');
    if (countQuery.query?.trim()) qb.andWhere("concat_ws(' ', vehicle.make, vehicle.model) ILIKE :searchText", { searchText: `%${countQuery.query.trim()}%` });
    if (countQuery.category !== undefined) qb.andWhere('vehicle.category = :category', { category: countQuery.category });
    if (countQuery.transmission !== undefined) qb.andWhere('vehicle.transmission = :transmission', { transmission: countQuery.transmission });
    if (countQuery.fuelType !== undefined) qb.andWhere('vehicle.fuelType = :fuelType', { fuelType: countQuery.fuelType });
    if (countQuery.seats !== undefined) qb.andWhere('vehicle.seats >= :seats', { seats: countQuery.seats });
    if (countQuery.maxDailyRate !== undefined) qb.andWhere('vehicle.dailyRate <= :rate', { rate: countQuery.maxDailyRate });
    if (countQuery.branch?.trim()) qb.andWhere('vehicle.branchName = :branch', { branch: countQuery.branch.trim() });
    return qb.getCount();
  }

  countFleet(): Promise<number> {
    return this.repository.count();
  }

  async search(query: SearchVehiclesQueryDto): Promise<Vehicle[]> {
    const qb = this.repository
      .createQueryBuilder('vehicle')
      .select([...VEHICLE_SELECT])
      .where('vehicle.isActive = :isActive', { isActive: true })
      .andWhere('vehicle.status NOT IN (:...unavailableStatuses)', {
        unavailableStatuses: [VehicleStatus.INACTIVE, VehicleStatus.MAINTENANCE],
      })
      .andWhere('EXISTS (SELECT 1 FROM branches branch WHERE branch.name = vehicle."branchName" AND branch."isActive" = true)')
      .orderBy('vehicle.dailyRate', 'ASC')
      .addOrderBy('vehicle.id', 'ASC')
      .skip((query.page - 1) * query.limit)
      .take(query.limit);

    const searchText = query.query?.trim();
    if (searchText !== undefined && searchText !== '') {
      qb.andWhere(
        "concat_ws(' ', vehicle.make, vehicle.model) ILIKE :searchText",
        { searchText: `%${searchText}%` },
      );
    }
    if (query.category !== undefined) {
      qb.andWhere('vehicle.category = :category', { category: query.category });
    }
    if (query.transmission !== undefined) {
      qb.andWhere('vehicle.transmission = :transmission', {
        transmission: query.transmission,
      });
    }
    if (query.fuelType !== undefined) {
      qb.andWhere('vehicle.fuelType = :fuelType', { fuelType: query.fuelType });
    }
    if (query.seats !== undefined) {
      qb.andWhere('vehicle.seats >= :seats', { seats: query.seats });
    }
    if (query.maxDailyRate !== undefined) {
      qb.andWhere('vehicle.dailyRate <= :maxDailyRate', {
        maxDailyRate: query.maxDailyRate,
      });
    }
    if (query.branch !== undefined && query.branch.trim() !== '') {
      qb.andWhere('vehicle.branchName = :branch', { branch: query.branch.trim() });
    }

    return qb.getMany();
  }

  async countAvailable(query: SearchVehiclesQueryDto, startAt: Date, endAt: Date): Promise<number> {
    const qb = this.repository.createQueryBuilder('vehicle')
      .select([...VEHICLE_SELECT])
      .where('vehicle.isActive = true')
      .andWhere('vehicle.status NOT IN (:...blockedStatuses)', {
        blockedStatuses: [VehicleStatus.INACTIVE, VehicleStatus.MAINTENANCE],
      })
      .andWhere('EXISTS (SELECT 1 FROM branches branch WHERE branch.name = vehicle."branchName" AND branch."isActive" = true)')
      .andWhere(`NOT EXISTS (
        SELECT 1 FROM reservations r
        WHERE r."vehicleId" = vehicle.id
          AND r.status = :confirmedStatus
          AND r."startAt" < :endAt
          AND r."endAt" > :startAt
      )`, { confirmedStatus: 'CONFIRMED', startAt, endAt })
      .andWhere(`NOT EXISTS (
        SELECT 1 FROM vehicle_blocks b
        WHERE b."vehicleId" = vehicle.id
          AND b."startAt" < :endAt
          AND b."endAt" > :startAt
      )`)
      .andWhere(`NOT EXISTS (
        SELECT 1 FROM reservations overdue
        WHERE overdue."vehicleId" = vehicle.id
          AND overdue."pickupAt" IS NOT NULL
          AND overdue."returnAt" IS NULL
          AND overdue."endAt" <= :now
      )`, { now: new Date() })
      .orderBy('vehicle.dailyRate', 'ASC')
      .addOrderBy('vehicle.id', 'ASC')
      .skip((query.page - 1) * query.limit)
      .take(query.limit);

    const searchText = query.query?.trim();
    if (searchText) qb.andWhere("concat_ws(' ', vehicle.make, vehicle.model) ILIKE :searchText", {searchText: `%${searchText}%`});
    if (query.category !== undefined) qb.andWhere('vehicle.category = :category', {category: query.category});
    if (query.transmission !== undefined) qb.andWhere('vehicle.transmission = :transmission', {transmission: query.transmission});
    if (query.fuelType !== undefined) qb.andWhere('vehicle.fuelType = :fuelType', {fuelType: query.fuelType});
    if (query.seats !== undefined) qb.andWhere('vehicle.seats >= :seats', {seats: query.seats});
    if (query.maxDailyRate !== undefined) qb.andWhere('vehicle.dailyRate <= :maxDailyRate', {maxDailyRate: query.maxDailyRate});
    if (query.branch?.trim()) qb.andWhere('vehicle.branchName = :branch', {branch: query.branch.trim()});
    return qb.getCount();
  }

  async findAvailable(query: SearchVehiclesQueryDto, startAt: Date, endAt: Date): Promise<Vehicle[]> {
    const qb = this.repository.createQueryBuilder('vehicle')
      .select([...VEHICLE_SELECT])
      .where('vehicle.isActive = true')
      .andWhere('vehicle.status NOT IN (:...blockedStatuses)', {
        blockedStatuses: [VehicleStatus.INACTIVE, VehicleStatus.MAINTENANCE],
      })
      .andWhere('EXISTS (SELECT 1 FROM branches branch WHERE branch.name = vehicle."branchName" AND branch."isActive" = true)')
      .andWhere(`NOT EXISTS (
        SELECT 1 FROM reservations r
        WHERE r."vehicleId" = vehicle.id
          AND r.status = :confirmedStatus
          AND r."startAt" < :endAt
          AND r."endAt" > :startAt
      )`, { confirmedStatus: 'CONFIRMED', startAt, endAt })
      .andWhere(`NOT EXISTS (
        SELECT 1 FROM vehicle_blocks b
        WHERE b."vehicleId" = vehicle.id
          AND b."startAt" < :endAt
          AND b."endAt" > :startAt
      )`)
      .andWhere(`NOT EXISTS (
        SELECT 1 FROM reservations overdue
        WHERE overdue."vehicleId" = vehicle.id
          AND overdue."pickupAt" IS NOT NULL
          AND overdue."returnAt" IS NULL
          AND overdue."endAt" <= :now
      )`, { now: new Date() })
      .orderBy('vehicle.dailyRate', 'ASC')
      .addOrderBy('vehicle.id', 'ASC')
      .skip((query.page - 1) * query.limit)
      .take(query.limit);

    const searchText = query.query?.trim();
    if (searchText) qb.andWhere("concat_ws(' ', vehicle.make, vehicle.model) ILIKE :searchText", {searchText: `%${searchText}%`});
    if (query.category !== undefined) qb.andWhere('vehicle.category = :category', {category: query.category});
    if (query.transmission !== undefined) qb.andWhere('vehicle.transmission = :transmission', {transmission: query.transmission});
    if (query.fuelType !== undefined) qb.andWhere('vehicle.fuelType = :fuelType', {fuelType: query.fuelType});
    if (query.seats !== undefined) qb.andWhere('vehicle.seats >= :seats', {seats: query.seats});
    if (query.maxDailyRate !== undefined) qb.andWhere('vehicle.dailyRate <= :maxDailyRate', {maxDailyRate: query.maxDailyRate});
    if (query.branch?.trim()) qb.andWhere('vehicle.branchName = :branch', {branch: query.branch.trim()});
    return qb.getMany();
  }

  async findPublicById(id: string): Promise<Vehicle | null> {
    return this.repository.createQueryBuilder('vehicle')
      .where('vehicle.id = :id', { id })
      .andWhere('vehicle.isActive = true')
      .andWhere('vehicle.status NOT IN (:...unavailableStatuses)', {
        unavailableStatuses: [VehicleStatus.INACTIVE, VehicleStatus.MAINTENANCE],
      })
      .andWhere('EXISTS (SELECT 1 FROM branches branch WHERE branch.name = vehicle."branchName" AND branch."isActive" = true)')
      .getOne();
  }

  async findById(id: string): Promise<Vehicle | null> {
    return this.repository.findOne({ where: { id } });
  }

  async findByIdForUpdate(
    manager: EntityManager,
    id: string,
  ): Promise<Vehicle | null> {
    return manager
      .getRepository(Vehicle)
      .createQueryBuilder('vehicle')
      .setLock('pessimistic_write')
      .where('vehicle.id = :id', { id })
      .getOne();
  }

  async findFleet(page: number, limit: number): Promise<Vehicle[]> {
    return this.repository
      .createQueryBuilder('vehicle')
      .select([...VEHICLE_SELECT])
      .orderBy('vehicle.branchName', 'ASC')
      .addOrderBy('vehicle.make', 'ASC')
      .addOrderBy('vehicle.model', 'ASC')
      .addOrderBy('vehicle.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit)
      .getMany();
  }

  async getFleetStats(): Promise<FleetStats> {
    const activeMaintenance = `EXISTS (
      SELECT 1 FROM vehicle_blocks active_block
      WHERE active_block."vehicleId" = vehicle.id
        AND active_block."startAt" <= :now
        AND active_block."endAt" > :now
    )`;
    const row = await this.repository
      .createQueryBuilder('vehicle')
      .select('COUNT(vehicle.id)', 'totalVehicles')
      .addSelect(
        `COUNT(vehicle.id) FILTER (WHERE vehicle.status = :availableStatus AND NOT ${activeMaintenance})`,
        'availableVehicles',
      )
      .addSelect(
        'COUNT(vehicle.id) FILTER (WHERE vehicle.status = :rentedStatus)',
        'rentedVehicles',
      )
      .addSelect(
        `COUNT(vehicle.id) FILTER (WHERE vehicle.status = :maintenanceStatus OR (vehicle.status = :availableStatus AND ${activeMaintenance}))`,
        'maintenanceVehicles',
      )
      .addSelect(
        'COUNT(vehicle.id) FILTER (WHERE vehicle.status = :inactiveStatus)',
        'inactiveVehicles',
      )
      .setParameters({
        availableStatus: VehicleStatus.AVAILABLE,
        rentedStatus: VehicleStatus.RENTED,
        maintenanceStatus: VehicleStatus.MAINTENANCE,
        inactiveStatus: VehicleStatus.INACTIVE,
        now: new Date(),
      })
      .getRawOne<{
        totalVehicles: string;
        availableVehicles: string;
        rentedVehicles: string;
        maintenanceVehicles: string;
        inactiveVehicles: string;
      }>();

    return {
      totalVehicles: Number(row?.totalVehicles ?? 0),
      availableVehicles: Number(row?.availableVehicles ?? 0),
      rentedVehicles: Number(row?.rentedVehicles ?? 0),
      maintenanceVehicles: Number(row?.maintenanceVehicles ?? 0),
      inactiveVehicles: Number(row?.inactiveVehicles ?? 0),
    };
  }

  async findBranchNames(): Promise<string[]> {
    const rows = await this.repository
      .createQueryBuilder('vehicle')
      .select('vehicle.branchName', 'branchName')
      .distinct(true)
      .where('vehicle.isActive = :isActive', { isActive: true })
      .andWhere('EXISTS (SELECT 1 FROM branches branch WHERE branch.name = vehicle."branchName" AND branch."isActive" = true)')
      .orderBy('vehicle.branchName', 'ASC')
      .getRawMany<{ branchName: string }>();

    return rows.map((row) => row.branchName);
  }

  create(input: CreateFleetVehicleInput): Vehicle {
    return this.repository.create({
      ...input,
      isActive: input.status !== VehicleStatus.INACTIVE,
    });
  }

  async save(vehicle: Vehicle): Promise<Vehicle> {
    return this.repository.save(vehicle);
  }

  async saveWithManager(
    manager: EntityManager,
    vehicle: Vehicle,
  ): Promise<Vehicle> {
    return manager.getRepository(Vehicle).save(vehicle);
  }
}
