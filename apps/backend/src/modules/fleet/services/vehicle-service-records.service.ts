import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { DataSource, QueryFailedError } from 'typeorm';
import { loadPage, type PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { moneyToCents } from '../../../common/validation/money';
import { AuditService } from '../../audit/services/audit.service';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { VehicleStatus } from '../../vehicles/entities/vehicle.entity';
import { ReservationsService } from '../../reservations/services/reservations.service';
import { VehicleServiceRecordsRepository } from '../repositories/vehicle-service-records.repository';
import { CreateVehicleServiceRecordDto } from '../dto/create-vehicle-service-record.dto';
import { VehicleServiceRecordResponseDto } from '../dto/vehicle-service-record-response.dto';
@Injectable()
export class VehicleServiceRecordsService {
  constructor(
    private readonly records: VehicleServiceRecordsRepository,
    private readonly vehicles: VehiclesService,
    private readonly reservations: ReservationsService,
    private readonly dataSource: DataSource,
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
      throw new BadRequestException('Completed service must have a valid past completion time');
    }
    try {
      return await this.dataSource.transaction(async (manager) => {
        const vehicle = await this.vehicles.getReservationVehicleForUpdate(manager, vehicleId);
        if (vehicle.status === VehicleStatus.RENTED)
          throw new ConflictException(
            'Cannot record completed service while the vehicle is rented',
          );
        if (input.vehicleBlockId !== undefined) {
          const block = await this.reservations.getVehicleBlockForServiceRecord(
            vehicleId,
            input.vehicleBlockId,
            manager,
          );
          if (input.completedAt < block.startAt)
            throw new BadRequestException('Completion cannot precede the planned service start');
        }
        if (input.odometerKm > vehicle.odometerKm) {
          await this.vehicles.updateFleetVehicle(
            vehicleId,
            { odometerKm: input.odometerKm },
            manager,
            actorUserId,
          );
        }
        const record = await this.records.insert(manager, {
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
        await this.audit.record(
          {
            actorUserId,
            source: AuditSource.REST,
            action: 'record_completed_vehicle_service',
            entityType: 'vehicle_service_record',
            entityId: record.id,
            metadata: { vehicleId, cost: record.cost, odometerKm: record.odometerKm },
          },
          manager,
        );
        return VehicleServiceRecordResponseDto.fromEntity(record);
      });
    } catch (error: unknown) {
      if (error instanceof QueryFailedError) {
        const cause: unknown = error.driverError;
        if (
          typeof cause === 'object' &&
          cause !== null &&
          'constraint' in cause &&
          [
            'idx_service_records_block',
            'service_odometer_history',
            'service_block_match',
            'service_vehicle_state',
          ].includes(String(cause.constraint))
        ) {
          throw new ConflictException(
            'Service record conflicts with the vehicle history or planned service',
          );
        }
      }
      throw error;
    }
  }
}
