import { CatalogueSummaryDto } from '../dto/catalogue-summary.dto';
import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import type { Repository, SelectQueryBuilder } from 'typeorm';

import { foldSearchText, foldedSearchColumn } from '../../../common/database/search-text';
import { FleetQueryDto } from '../dto/fleet-query.dto';
import { ReservationStatus } from '../../reservations/entities/reservation.entity';
import { SearchVehiclesQueryDto, VehicleSort } from '../dto/search-vehicles-query.dto';
import { Vehicle, VehicleStatus, VehicleCategory } from '../entities/vehicle.entity';
import { CreateFleetVehicleInput } from '../types/create-fleet-vehicle.input';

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
  'vehicle.branchId',
  'vehicle.latitude',
  'vehicle.longitude',
  'vehicle.createdAt',
  'vehicle.updatedAt',
] as const;

export interface AvailabilityInterval {
  readonly startAt: Date;
  readonly endAt: Date;
  /** Upper limit for dailyRate × rentalDays, the price the booking will charge. */
  readonly maxTotalPrice?: { readonly amount: number; readonly rentalDays: number };
}

const SORT_ORDER: Readonly<Record<VehicleSort, readonly [string, 'ASC' | 'DESC'][]>> = {
  [VehicleSort.PRICE_ASC]: [['vehicle.dailyRate', 'ASC']],
  [VehicleSort.PRICE_DESC]: [['vehicle.dailyRate', 'DESC']],
  [VehicleSort.NAME_ASC]: [
    ['vehicle.make', 'ASC'],
    ['vehicle.model', 'ASC'],
  ],
};

/** A stable tiebreaker keeps OFFSET pages from repeating or skipping vehicles. */
function applySort(qb: SelectQueryBuilder<Vehicle>, sort = VehicleSort.PRICE_ASC): void {
  qb.orderBy();
  for (const [column, direction] of SORT_ORDER[sort]) qb.addOrderBy(column, direction);
  qb.addOrderBy('vehicle.id', 'ASC');
}

export interface FleetStats {
  readonly totalVehicles: number;
  readonly availableVehicles: number;
  readonly rentedVehicles: number;
  readonly maintenanceVehicles: number;
  readonly inactiveVehicles: number;
}

@Injectable()
export class VehiclesRepository {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  private get repository(): Repository<Vehicle> {
    return this.txHost.tx.getRepository(Vehicle);
  }

  private buildPublicSearchQuery(
    query: SearchVehiclesQueryDto,
    interval?: AvailabilityInterval,
    now = new Date(),
  ): SelectQueryBuilder<Vehicle> {
    const plannedBranchId =
      interval === undefined
        ? 'vehicle."branchId"'
        : `COALESCE((SELECT previous."returnBranchId" FROM reservations previous
      WHERE previous."vehicleId" = vehicle.id AND previous.status = :confirmedStatus AND previous."endAt" <= :startAt
      ORDER BY previous."endAt" DESC LIMIT 1), vehicle."branchId")`;
    const plannedBranchName = `(SELECT planned.name FROM branches planned WHERE planned.id = ${plannedBranchId})`;

    const qb = this.repository
      .createQueryBuilder('vehicle')
      .select([...VEHICLE_SELECT])
      .where('vehicle.isActive = :isActive', { isActive: true })
      .andWhere('vehicle.status NOT IN (:...unavailableStatuses)', {
        unavailableStatuses: [VehicleStatus.INACTIVE, VehicleStatus.MAINTENANCE],
      })
      .andWhere(
        `EXISTS (SELECT 1 FROM branches branch WHERE branch.id = ${plannedBranchId} AND branch."isActive" = true)`,
      );

    if (interval !== undefined) {
      this.applyAvailability(qb, plannedBranchId, plannedBranchName, interval, now);
    }
    this.applyFilters(qb, query, plannedBranchName);

    return qb;
  }

  /**
   * Availability predicates intentionally mirror ReservationsRepository.hasOverlap,
   * ReservationsRepository.hasOverdueOpenRental, and VehicleBlocksRepository.hasOverlap
   * so catalog search and booking enforce identical availability rules.
   */
  private applyAvailability(
    qb: SelectQueryBuilder<Vehicle>,
    plannedBranchId: string,
    plannedBranchName: string,
    interval: AvailabilityInterval,
    now: Date,
  ): void {
    const { startAt, endAt, maxTotalPrice } = interval;
    if (maxTotalPrice !== undefined) {
      qb.andWhere('vehicle.dailyRate * :rentalDays <= :maxTotalPrice', {
        rentalDays: maxTotalPrice.rentalDays,
        maxTotalPrice: maxTotalPrice.amount,
      });
    }
    qb.addSelect(plannedBranchId, 'planned_branch_id')
      .addSelect(plannedBranchName, 'planned_branch_name')
      .andWhere(
        `NOT EXISTS (
        SELECT 1 FROM reservations r
        WHERE r."vehicleId" = vehicle.id
          AND r.status = :confirmedStatus
          AND LEAST(r."startAt", r."pickupAt") < :endAt
          AND r."endAt" > :startAt
      )`,
        { confirmedStatus: ReservationStatus.CONFIRMED, startAt, endAt },
      )
      .andWhere(
        `NOT EXISTS (
        SELECT 1 FROM vehicle_blocks b
        WHERE b."vehicleId" = vehicle.id
          AND b."startAt" < :endAt
          AND b."endAt" > :startAt
      )`,
      )
      .andWhere(
        `NOT EXISTS (
        SELECT 1 FROM reservations overdue
        WHERE overdue."vehicleId" = vehicle.id
          AND overdue."pickupAt" IS NOT NULL
          AND overdue."returnAt" IS NULL
          AND overdue."endAt" <= :now
      )`,
        { now },
      );
  }

  private applyFilters(
    qb: SelectQueryBuilder<Vehicle>,
    query: SearchVehiclesQueryDto,
    plannedBranchName: string,
  ): void {
    const searchText = query.query?.trim();
    if (searchText) {
      qb.andWhere(
        `${foldedSearchColumn("vehicle.make || ' ' || vehicle.model")} LIKE :searchText`,
        {
          searchText: `%${foldSearchText(searchText)}%`,
        },
      );
    }
    if (query.category !== undefined) {
      qb.andWhere('vehicle.category = :category', { category: query.category });
    }
    if (query.transmission !== undefined) {
      qb.andWhere('vehicle.transmission = :transmission', { transmission: query.transmission });
    }
    if (query.fuelType !== undefined) {
      qb.andWhere('vehicle.fuelType = :fuelType', { fuelType: query.fuelType });
    }
    if (query.seats !== undefined) {
      qb.andWhere('vehicle.seats >= :seats', { seats: query.seats });
    }
    if (query.maxDailyRate !== undefined) {
      qb.andWhere('vehicle.dailyRate <= :maxDailyRate', { maxDailyRate: query.maxDailyRate });
    }
    const branch = query.branch?.trim();
    if (branch) {
      qb.andWhere(`${plannedBranchName} = :branch`, { branch });
    }
  }

  async getCatalogueSummary(): Promise<CatalogueSummaryDto> {
    const rows = await this.buildPublicSearchQuery(new SearchVehiclesQueryDto())
      .select('vehicle.category', 'category')
      .addSelect('vehicle.currency', 'currency')
      .addSelect('COUNT(vehicle.id)', 'count')
      .addSelect('MIN(vehicle.dailyRate)', 'minDailyRate')
      .addSelect('MAX(vehicle.dailyRate)', 'maxDailyRate')
      .groupBy('vehicle.category')
      .addGroupBy('vehicle.currency')
      .orderBy('vehicle.category', 'ASC')
      .getRawMany<{
        category: VehicleCategory;
        currency: string;
        count: string;
        minDailyRate: string;
        maxDailyRate: string;
      }>();
    const categories = rows.map((row) => ({
      category: row.category,
      currency: row.currency.trim(),
      count: Number(row.count),
      minDailyRate: Number(row.minDailyRate),
      maxDailyRate: Number(row.maxDailyRate),
    }));
    return {
      totalVehicles: categories.reduce((count, category) => count + category.count, 0),
      categories,
    };
  }

  countSearch(query: SearchVehiclesQueryDto): Promise<number> {
    return this.buildPublicSearchQuery(query).getCount();
  }

  private buildFleetQuery(
    filter: Pick<FleetQueryDto, 'query' | 'branch' | 'status'> = {},
  ): SelectQueryBuilder<Vehicle> {
    const qb = this.repository.createQueryBuilder('vehicle').select([...VEHICLE_SELECT]);
    if (filter.query?.trim())
      qb.andWhere(
        `${foldedSearchColumn("vehicle.make || ' ' || vehicle.model || ' ' || vehicle.\"registrationPlate\" || ' ' || vehicle.vin")} LIKE :fleetSearch`,
        { fleetSearch: `%${foldSearchText(filter.query.trim())}%` },
      );
    if (filter.branch)
      qb.andWhere('vehicle.branchName = :fleetBranch', { fleetBranch: filter.branch });
    if (filter.status) {
      const maintenance = `EXISTS (SELECT 1 FROM vehicle_blocks b WHERE b."vehicleId" = vehicle.id AND b."startAt" <= :now AND b."endAt" > :now)`;
      const effectiveStatus = `CASE WHEN vehicle.status = :available AND ${maintenance} THEN :maintenance ELSE vehicle.status END`;
      qb.andWhere(`${effectiveStatus} = :fleetStatus`, {
        fleetStatus: filter.status,
        now: new Date(),
        available: VehicleStatus.AVAILABLE,
        maintenance: VehicleStatus.MAINTENANCE,
      });
    }
    return qb;
  }

  countFleet(filter: Pick<FleetQueryDto, 'query' | 'branch' | 'status'> = {}): Promise<number> {
    return this.buildFleetQuery(filter).getCount();
  }

  findFleetMap(filter: FleetQueryDto): Promise<Vehicle[]> {
    return this.buildFleetQuery(filter).orderBy('vehicle.id', 'ASC').getMany();
  }

  search(query: SearchVehiclesQueryDto): Promise<Vehicle[]> {
    const qb = this.buildPublicSearchQuery(query);
    applySort(qb, query.sort);
    return qb
      .skip((query.page - 1) * query.limit)
      .take(query.limit + (query.includeTotal === false ? 1 : 0))
      .getMany();
  }

  countAvailable(query: SearchVehiclesQueryDto, interval: AvailabilityInterval): Promise<number> {
    return this.buildPublicSearchQuery(query, interval, new Date()).getCount();
  }

  async findAvailable(
    query: SearchVehiclesQueryDto,
    interval: AvailabilityInterval,
  ): Promise<Vehicle[]> {
    const qb = this.buildPublicSearchQuery(query, interval, new Date());
    applySort(qb, query.sort);
    const result = await qb
      .skip((query.page - 1) * query.limit)
      .take(query.limit + (query.includeTotal === false ? 1 : 0))
      .getRawAndEntities<{
        vehicle_id: string;
        planned_branch_id: string;
        planned_branch_name: string;
      }>();
    const locations = new Map(result.raw.map((row) => [row.vehicle_id, row]));
    for (const vehicle of result.entities) {
      const planned = locations.get(vehicle.id);
      if (planned !== undefined) {
        vehicle.branchId = planned.planned_branch_id;
        vehicle.branchName = planned.planned_branch_name;
      }
    }
    return result.entities;
  }

  async findPublicById(id: string): Promise<Vehicle | null> {
    return this.repository
      .createQueryBuilder('vehicle')
      .select([...VEHICLE_SELECT])
      .where('vehicle.id = :id', { id })
      .andWhere('vehicle.isActive = true')
      .andWhere('vehicle.status NOT IN (:...unavailableStatuses)', {
        unavailableStatuses: [VehicleStatus.INACTIVE, VehicleStatus.MAINTENANCE],
      })
      .andWhere(
        'EXISTS (SELECT 1 FROM branches branch WHERE branch.name = vehicle."branchName" AND branch."isActive" = true)',
      )
      .getOne();
  }

  async findById(id: string): Promise<Vehicle | null> {
    return this.repository.findOne({ where: { id } });
  }

  async findByIdForUpdate(id: string): Promise<Vehicle | null> {
    return this.repository
      .createQueryBuilder('vehicle')
      .select([...VEHICLE_SELECT])
      .setLock('pessimistic_write')
      .where('vehicle.id = :id', { id })
      .getOne();
  }

  async findFleet(
    page: number,
    limit: number,
    includeTotal = true,
    filter: Pick<FleetQueryDto, 'query' | 'branch' | 'status'> = {},
  ): Promise<Vehicle[]> {
    return this.buildFleetQuery(filter)
      .orderBy('vehicle.branchName', 'ASC')
      .addOrderBy('vehicle.make', 'ASC')
      .addOrderBy('vehicle.model', 'ASC')
      .addOrderBy('vehicle.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit + (includeTotal ? 0 : 1))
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
      .andWhere(
        'EXISTS (SELECT 1 FROM branches branch WHERE branch.name = vehicle."branchName" AND branch."isActive" = true)',
      )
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
}
