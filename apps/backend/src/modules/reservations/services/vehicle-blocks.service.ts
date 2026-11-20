import { Transactional } from '@nestjs-cls/transactional';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';

import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { VehiclesService } from '../../vehicles/services/vehicles.service';
import { CreateVehicleBlockDto } from '../dto/create-vehicle-block.dto';
import { VehicleBlockResponseDto } from '../dto/vehicle-block-response.dto';
import { ReservationsRepository } from '../repositories/reservations.repository';
import { VehicleBlocksRepository } from '../repositories/vehicle-blocks.repository';

const RESERVATION_OVERLAP_SQLSTATE = '23P01';

function hasDatabaseErrorCode(error: unknown): error is { code: string } {
  return (
    typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
  );
}

@Injectable()
export class VehicleBlocksService {
  constructor(
    private readonly vehiclesService: VehiclesService,
    private readonly reservationsRepository: ReservationsRepository,
    private readonly vehicleBlocksRepository: VehicleBlocksRepository,
    @Optional() private readonly auditService?: AuditService,
  ) {}

  findActiveMaintenanceVehicleIds(vehicleIds: readonly string[]): Promise<Set<string>> {
    return this.vehicleBlocksRepository.findActiveVehicleIds(vehicleIds, new Date());
  }

  async getVehicleBlockForServiceRecord(
    vehicleId: string,
    blockId: string,
  ): Promise<{ startAt: Date; endAt: Date }> {
    const block = await this.vehicleBlocksRepository.findById(blockId, vehicleId);
    if (block === null) {
      throw new NotFoundException({
        message: 'Maintenance block not found for this vehicle',
        code: 'MAINTENANCE_BLOCK_NOT_FOUND',
      });
    }
    return { startAt: block.startAt, endAt: block.endAt };
  }

  async listVehicleBlocksForAdmin(vehicleId: string): Promise<VehicleBlockResponseDto[]> {
    await this.vehiclesService.getFleetVehicleById(vehicleId);
    return (await this.vehicleBlocksRepository.listByVehicle(vehicleId)).map(
      VehicleBlockResponseDto.fromEntity,
    );
  }

  async createVehicleBlockForAdmin(
    vehicleId: string,
    dto: CreateVehicleBlockDto,
    actorUserId?: string,
  ): Promise<VehicleBlockResponseDto> {
    this.assertValidInterval(dto.startAt, dto.endAt);
    if (dto.startAt.getTime() <= Date.now()) {
      throw new BadRequestException({
        message: 'Maintenance start must be in the future',
        code: 'MAINTENANCE_START_IN_PAST',
      });
    }
    if (dto.reason.trim() === '') {
      throw new BadRequestException({
        message: 'Maintenance reason is required',
        code: 'MAINTENANCE_REASON_REQUIRED',
      });
    }

    try {
      return await this.insertVehicleBlock(vehicleId, dto, actorUserId);
    } catch (error: unknown) {
      if (
        error instanceof QueryFailedError &&
        hasDatabaseErrorCode(error.driverError) &&
        error.driverError.code === RESERVATION_OVERLAP_SQLSTATE
      ) {
        throw new ConflictException({
          message: 'Planned maintenance overlaps another block',
          code: 'MAINTENANCE_BLOCK_OVERLAP',
        });
      }
      throw error;
    }
  }

  @Transactional()
  async deleteVehicleBlockForAdmin(
    vehicleId: string,
    blockId: string,
    actorUserId?: string,
  ): Promise<void> {
    await this.vehiclesService.getReservationVehicleForUpdate(vehicleId);
    const deletedBlock = await this.vehicleBlocksRepository.delete(blockId, vehicleId);
    if (deletedBlock === null) {
      throw new NotFoundException({
        message: 'Maintenance block not found',
        code: 'MAINTENANCE_BLOCK_NOT_FOUND',
      });
    }
    await this.recordAdminAudit(
      actorUserId,
      'delete_vehicle_maintenance',
      'vehicle_block',
      blockId,
      {
        vehicleId,
        reason: deletedBlock.reason,
        startAt: deletedBlock.startAt.toISOString(),
        endAt: deletedBlock.endAt.toISOString(),
      },
    );
  }

  @Transactional()
  private async insertVehicleBlock(
    vehicleId: string,
    dto: CreateVehicleBlockDto,
    actorUserId?: string,
  ): Promise<VehicleBlockResponseDto> {
    // Reservation creation locks this same vehicle row.
    await this.vehiclesService.getReservationVehicleForUpdate(vehicleId);
    if (dto.startAt.getTime() <= Date.now()) {
      throw new BadRequestException({
        message: 'Maintenance start must be in the future',
        code: 'MAINTENANCE_START_IN_PAST',
      });
    }
    if (await this.reservationsRepository.hasOverlap(vehicleId, dto.startAt, dto.endAt)) {
      throw new ConflictException({
        message: 'A confirmed reservation overlaps planned maintenance',
        code: 'MAINTENANCE_RESERVATION_OVERLAP',
      });
    }
    if (await this.vehicleBlocksRepository.hasOverlap(vehicleId, dto.startAt, dto.endAt)) {
      throw new ConflictException({
        message: 'Planned maintenance overlaps another block',
        code: 'MAINTENANCE_BLOCK_OVERLAP',
      });
    }
    const block = await this.vehicleBlocksRepository.insert(
      vehicleId,
      dto.startAt,
      dto.endAt,
      dto.reason.trim(),
    );
    await this.recordAdminAudit(
      actorUserId,
      'create_vehicle_maintenance',
      'vehicle_block',
      block.id,
      {
        vehicleId,
        reason: block.reason,
        startAt: block.startAt.toISOString(),
        endAt: block.endAt.toISOString(),
      },
    );
    return VehicleBlockResponseDto.fromEntity(block);
  }

  private assertValidInterval(startAt: Date, endAt: Date): void {
    if (!Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime())) {
      throw new BadRequestException({
        message: 'Reservation dates must be valid',
        code: 'RESERVATION_INVALID_DATES',
      });
    }
    if (endAt.getTime() <= startAt.getTime()) {
      throw new BadRequestException({
        message: 'The rental end must be later than the start.',
        code: 'RESERVATION_INVALID_DATE_RANGE',
      });
    }
  }

  private async recordAdminAudit(
    actorUserId: string | undefined,
    action: string,
    entityType: string,
    entityId: string,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    // Keep the write and its audit entry in the same transaction.
    if (actorUserId !== undefined) {
      if (this.auditService === undefined) {
        throw new Error('AuditService is required for authenticated admin writes');
      }
      await this.auditService.record({
        actorUserId,
        source: AuditSource.REST,
        action,
        entityType,
        entityId,
        metadata,
      });
    }
  }
}
