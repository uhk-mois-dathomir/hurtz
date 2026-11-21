import { Transactional } from '@nestjs-cls/transactional';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';

import { getDatabaseConstraintName } from '../../../common/database/postgres-errors';
import { loadPage, type PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { moneyToCents } from '../../../common/validation/money';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { VehicleBlocksService } from '../../reservations/services/vehicle-blocks.service';
import { VehicleStatus } from '../../vehicles/entities/vehicle.entity';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { CreateVehicleServiceRecordDto } from '../dto/create-vehicle-service-record.dto';
import { VehicleServiceRecordResponseDto } from '../dto/vehicle-service-record-response.dto';
import { VehicleServiceRecordsRepository } from '../repositories/vehicle-service-records.repository';

const SERVICE_RECORD_CONFLICT_CONSTRAINTS: ReadonlySet<string> = new Set([
  'idx_service_records_block',
  'service_odometer_history',
  'service_block_match',
  'service_vehicle_state',
]);

@Injectable()
export class VehicleServiceRecordsService {
  constructor(
    private readonly records: VehicleServiceRecordsRepository,
    private readonly vehicles: VehiclesService,
    private readonly vehicleBlocks: VehicleBlocksService,
    private readonly audit: AuditService,
  ) {}

  async list(
    vehicleId: string,
    page: number,
    limit: number,
    includeTotal = true,
  ): Promise<PaginatedResponseDto<VehicleServiceRecordResponseDto>> {
    await this.vehicles.getFleetVehicleById(vehicleId);
    return loadPage(
      async () =>
        (await this.records.list(vehicleId, page, limit, includeTotal)).map(
          VehicleServiceRecordResponseDto.fromEntity,
        ),
      () => this.records.count(vehicleId),
      page,
      limit,
      includeTotal,
    );
  }

  async create(
    vehicleId: string,
    input: CreateVehicleServiceRecordDto,
    actorUserId: string,
  ): Promise<VehicleServiceRecordResponseDto> {
    moneyToCents(input.cost, true);
    if (!Number.isFinite(input.completedAt.getTime()) || input.completedAt.getTime() > Date.now()) {
      throw new BadRequestException({
        message: 'Service completion time must be valid and cannot be in the future.',
        code: 'SERVICE_COMPLETION_TIME_INVALID',
      });
    }
    try {
      return await this.recordCompletedService(vehicleId, input, actorUserId);
    } catch (error: unknown) {
      const constraint = getDatabaseConstraintName(error);
      if (constraint !== undefined && SERVICE_RECORD_CONFLICT_CONSTRAINTS.has(constraint)) {
        throw new ConflictException({
          message: 'Service record conflicts with the vehicle history or planned service',
          code: 'SERVICE_HISTORY_CONFLICT',
        });
      }
      throw error;
    }
  }

  @Transactional()
  private async recordCompletedService(
    vehicleId: string,
    input: CreateVehicleServiceRecordDto,
    actorUserId: string,
  ): Promise<VehicleServiceRecordResponseDto> {
    const vehicle = await this.vehicles.getReservationVehicleForUpdate(vehicleId);
    if (vehicle.status === VehicleStatus.RENTED) {
      throw new ConflictException({
        message: 'A completed service cannot be recorded while the vehicle is rented.',
        code: 'SERVICE_VEHICLE_RENTED',
      });
    }
    if (input.vehicleBlockId !== undefined) {
      const block = await this.vehicleBlocks.getVehicleBlockForServiceRecord(
        vehicleId,
        input.vehicleBlockId,
      );
      if (input.completedAt < block.startAt) {
        throw new BadRequestException({
          message: 'Service completion time cannot precede the planned start.',
          code: 'SERVICE_COMPLETION_BEFORE_START',
        });
      }
    }
    if (input.odometerKm > vehicle.odometerKm) {
      await this.vehicles.updateFleetVehicle(
        vehicleId,
        { odometerKm: input.odometerKm },
        actorUserId,
      );
    }
    const record = await this.records.insert({
      vehicleId,
      vehicleBlockId: input.vehicleBlockId ?? null,
      completedAt: input.completedAt,
      result: input.result.trim(),
      provider: input.provider?.trim() ?? null,
      cost: input.cost,
      currency: vehicle.currency,
      odometerKm: input.odometerKm,
      recordedBy: actorUserId,
    });
    await this.audit.record({
      actorUserId,
      source: AuditSource.REST,
      action: 'record_completed_vehicle_service',
      entityType: 'vehicle_service_record',
      entityId: record.id,
      metadata: { vehicleId, cost: record.cost, odometerKm: record.odometerKm },
    });
    return VehicleServiceRecordResponseDto.fromEntity(record);
  }
}
