import { DataSource, QueryFailedError, type EntityManager } from 'typeorm';

import {
  BadRequestException,
  ConflictException,
  Injectable,
  Optional,
  NotFoundException,
} from '@nestjs/common';

import { assertBranchOpen, validateOpeningHours } from '../domain/opening-hours';

import { assertCoordinates } from '../../../common/validation/coordinates';

import { isUniqueConstraintViolation } from '../../../common/database/postgres-errors';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { BranchResponseDto } from '../dto/branch-response.dto';
import { CreateBranchDto } from '../dto/create-branch.dto';
import { UpdateBranchDto } from '../dto/update-branch.dto';
import { BranchesRepository } from '../repositories/branches.repository';

@Injectable()
export class BranchesService {
  constructor(
    private readonly branchesRepository: BranchesRepository,
    private readonly dataSource: DataSource,
    @Optional() private readonly auditService?: AuditService,
  ) {}

  assertOpenAt(branch: BranchResponseDto, at: Date): void {
    assertBranchOpen(branch, at);
  }

  async listActive(): Promise<BranchResponseDto[]> {
    const branches = await this.branchesRepository.findActive();
    return branches.map(BranchResponseDto.fromEntity);
  }

  async listAll(): Promise<BranchResponseDto[]> {
    const branches = await this.branchesRepository.findAll();
    return branches.map(BranchResponseDto.fromEntity);
  }

  async assertActive(name: string, manager?: EntityManager): Promise<void> {
    const branch = await this.branchesRepository.findByName(name.trim(), manager);
    if (branch === null || !branch.isActive) {
      throw new ConflictException('Branch does not exist or is inactive');
    }
  }

  async getPublicById(id: string): Promise<BranchResponseDto> {
    const branch = await this.branchesRepository.findById(id);
    if (branch === null) throw new NotFoundException('Branch not found');
    return BranchResponseDto.fromEntity(branch);
  }

  async getActiveById(id: string, manager?: EntityManager): Promise<BranchResponseDto> {
    const branch = await this.branchesRepository.findById(id, manager);
    if (branch === null || !branch.isActive)
      throw new ConflictException('Branch does not exist or is inactive');
    return BranchResponseDto.fromEntity(branch);
  }

  async create(dto: CreateBranchDto, actorUserId?: string): Promise<BranchResponseDto> {
    const name = dto.name.trim();
    if (name === '') {
      throw new BadRequestException('Branch name cannot be blank');
    }
    if ((await this.branchesRepository.findByName(name)) !== null) {
      throw new ConflictException('Branch already exists');
    }

    const branch = this.branchesRepository.create(name);
    validateOpeningHours(dto.openingHours ?? null);
    branch.openingHours = dto.openingHours ?? null;
    branch.timeZone = dto.timeZone ?? 'Europe/Prague';
    branch.address = dto.address?.trim() ?? null;
    branch.latitude = dto.latitude ?? null;
    branch.longitude = dto.longitude ?? null;
    assertCoordinates(branch.latitude, branch.longitude);

    try {
      return await this.dataSource.transaction(async (manager) => {
        const saved = await this.branchesRepository.save(branch, manager);
        if (actorUserId !== undefined && this.auditService !== undefined) {
          await this.auditService.record(
            {
              actorUserId,
              source: AuditSource.REST,
              action: 'create_branch',
              entityType: 'branch',
              entityId: saved.id,
              metadata: { name: saved.name, isActive: saved.isActive },
            },
            manager,
          );
        }
        return BranchResponseDto.fromEntity(saved);
      });
    } catch (error: unknown) {
      if (
        isUniqueConstraintViolation(error, 'branches_pkey') ||
        isUniqueConstraintViolation(error, 'uq_branches_name')
      ) {
        throw new ConflictException('Branch already exists');
      }
      throw error;
    }
  }

  async update(
    name: string,
    dto: UpdateBranchDto,
    actorUserId?: string,
  ): Promise<BranchResponseDto> {
    try {
      return await this.dataSource.transaction(async (manager) => {
        const branch = await this.branchesRepository.findByNameForUpdate(manager, name);
        if (branch === null) {
          throw new NotFoundException('Branch not found');
        }

        if (dto.name !== undefined) {
          branch.name = dto.name.trim();
          if (!branch.name) throw new BadRequestException('Branch name cannot be blank');
        }
        if (dto.openingHours !== undefined) {
          validateOpeningHours(dto.openingHours);
          branch.openingHours = dto.openingHours;
        }
        if (dto.timeZone !== undefined) branch.timeZone = dto.timeZone;
        if (dto.address !== undefined) branch.address = dto.address.trim();
        if (dto.latitude !== undefined) branch.latitude = dto.latitude;
        if (dto.longitude !== undefined) branch.longitude = dto.longitude;
        if (dto.isActive !== undefined) branch.isActive = dto.isActive;
        assertCoordinates(branch.latitude ?? null, branch.longitude ?? null);
        branch.updatedAt = new Date();

        const saved = await this.branchesRepository.save(branch, manager);
        if (actorUserId !== undefined && this.auditService !== undefined) {
          await this.auditService.record(
            {
              actorUserId,
              source: AuditSource.REST,
              action: 'update_branch',
              entityType: 'branch',
              entityId: saved.id,
              metadata: { changes: Object.keys(dto), isActive: saved.isActive },
            },
            manager,
          );
        }
        return BranchResponseDto.fromEntity(saved);
      });
    } catch (error: unknown) {
      if (isUniqueConstraintViolation(error, 'uq_branches_name'))
        throw new ConflictException('Branch already exists');
      if (error instanceof QueryFailedError) {
        const cause: unknown = error.driverError;
        if (
          typeof cause === 'object' &&
          cause !== null &&
          'constraint' in cause &&
          cause.constraint === 'branch_active_rentals'
        ) {
          throw new ConflictException(
            'Branch cannot be deactivated while rentals or future reservations exist',
          );
        }
      }
      throw error;
    }
  }
}
