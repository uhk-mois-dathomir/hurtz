import { DEFAULT_AFTER_HOURS_RETURN_INSTRUCTIONS } from '../domain/after-hours-return';
import { Transactional } from '@nestjs-cls/transactional';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import {
  getDatabaseConstraintName,
  isUniqueConstraintViolation,
} from '../../../common/database/postgres-errors';
import { DEFAULT_BUSINESS_TIME_ZONE } from '../../../common/time/time-zone';
import { assertCoordinates } from '../../../common/validation/coordinates';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { assertBranchOpen, validateOpeningHours } from '../domain/opening-hours';
import { BranchResponseDto } from '../dto/branch-response.dto';
import { CreateBranchDto } from '../dto/create-branch.dto';
import { UpdateBranchDto } from '../dto/update-branch.dto';
import { BranchesRepository } from '../repositories/branches.repository';

function branchNotFoundException(): NotFoundException {
  return new NotFoundException({ message: 'Branch not found', code: 'BRANCH_NOT_FOUND' });
}

function branchNotActiveException(): ConflictException {
  return new ConflictException({
    message: 'Branch does not exist or is inactive.',
    code: 'BRANCH_NOT_ACTIVE',
  });
}

function branchNameExistsException(): ConflictException {
  return new ConflictException({
    message: 'A branch with this name already exists.',
    code: 'BRANCH_NAME_EXISTS',
  });
}

function requireBranchName(rawName: string): string {
  const name = rawName.trim();
  if (name === '') {
    throw new BadRequestException({
      message: 'Branch name cannot be blank',
      code: 'BRANCH_NAME_REQUIRED',
    });
  }
  return name;
}

@Injectable()
export class BranchesService {
  constructor(
    private readonly branchesRepository: BranchesRepository,
    private readonly auditService: AuditService,
  ) {}

  assertOpenAt(branch: BranchResponseDto, at: Date): void {
    assertBranchOpen(branch, at);
  }

  assertReturnAllowedAt(branch: BranchResponseDto, at: Date): void {
    if (branch.afterHoursReturnInstructions == null) this.assertOpenAt(branch, at);
  }

  async listActive(): Promise<BranchResponseDto[]> {
    const branches = await this.branchesRepository.findActive();
    return branches.map(BranchResponseDto.fromEntity);
  }

  /** Administration must also see deactivated branches so they can be restored. */
  async listAll(): Promise<BranchResponseDto[]> {
    const branches = await this.branchesRepository.findAll();
    return branches.map(BranchResponseDto.fromEntity);
  }

  async assertActive(name: string): Promise<void> {
    await this.getActiveByName(name);
  }

  async getActiveByName(name: string): Promise<BranchResponseDto> {
    const branch = await this.branchesRepository.findByName(name.trim());
    if (branch === null || !branch.isActive) {
      throw branchNotActiveException();
    }
    return BranchResponseDto.fromEntity(branch);
  }

  async getPublicById(id: string): Promise<BranchResponseDto> {
    const branch = await this.branchesRepository.findById(id);
    if (branch === null) throw branchNotFoundException();
    return BranchResponseDto.fromEntity(branch);
  }

  async getActiveById(id: string): Promise<BranchResponseDto> {
    const branch = await this.branchesRepository.findById(id);
    if (branch === null || !branch.isActive) {
      throw branchNotActiveException();
    }
    return BranchResponseDto.fromEntity(branch);
  }

  async create(dto: CreateBranchDto, actorUserId?: string): Promise<BranchResponseDto> {
    const name = requireBranchName(dto.name);
    if ((await this.branchesRepository.findByName(name)) !== null) {
      throw branchNameExistsException();
    }

    const branch = this.branchesRepository.create(name);
    validateOpeningHours(dto.openingHours ?? null);
    branch.openingHours = dto.openingHours ?? null;
    branch.afterHoursReturnInstructions =
      dto.afterHoursReturnInstructions === undefined
        ? DEFAULT_AFTER_HOURS_RETURN_INSTRUCTIONS
        : (dto.afterHoursReturnInstructions?.trim() ?? null);
    branch.timeZone = dto.timeZone ?? DEFAULT_BUSINESS_TIME_ZONE;
    branch.address = dto.address?.trim() ?? null;
    branch.latitude = dto.latitude ?? null;
    branch.longitude = dto.longitude ?? null;
    assertCoordinates(branch.latitude, branch.longitude);

    try {
      return await this.saveNewBranch(branch, actorUserId);
    } catch (error: unknown) {
      if (
        isUniqueConstraintViolation(error, 'branches_pkey') ||
        isUniqueConstraintViolation(error, 'uq_branches_name')
      ) {
        throw branchNameExistsException();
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
      return await this.updateBranch(name, dto, actorUserId);
    } catch (error: unknown) {
      if (isUniqueConstraintViolation(error, 'uq_branches_name')) {
        throw branchNameExistsException();
      }
      if (getDatabaseConstraintName(error) === 'branch_active_rentals') {
        throw new ConflictException({
          message: 'Branch cannot be deactivated while rentals or future reservations exist',
          code: 'BRANCH_HAS_RESERVATIONS',
        });
      }
      throw error;
    }
  }

  @Transactional()
  private async updateBranch(
    name: string,
    dto: UpdateBranchDto,
    actorUserId?: string,
  ): Promise<BranchResponseDto> {
    const branch = await this.branchesRepository.findByNameForUpdate(name);
    if (branch === null) {
      throw branchNotFoundException();
    }

    if (dto.name !== undefined) {
      branch.name = requireBranchName(dto.name);
    }
    if (dto.openingHours !== undefined) {
      validateOpeningHours(dto.openingHours);
      branch.openingHours = dto.openingHours;
    }
    if (dto.afterHoursReturnInstructions !== undefined) {
      branch.afterHoursReturnInstructions = dto.afterHoursReturnInstructions?.trim() ?? null;
    }
    if (dto.timeZone !== undefined) branch.timeZone = dto.timeZone;
    if (dto.address !== undefined) branch.address = dto.address.trim();
    if (dto.latitude !== undefined) branch.latitude = dto.latitude;
    if (dto.longitude !== undefined) branch.longitude = dto.longitude;
    if (dto.isActive !== undefined) branch.isActive = dto.isActive;
    assertCoordinates(branch.latitude ?? null, branch.longitude ?? null);
    branch.updatedAt = new Date();

    const saved = await this.branchesRepository.save(branch);
    if (actorUserId !== undefined) {
      await this.auditService.record({
        actorUserId,
        source: AuditSource.REST,
        action: 'update_branch',
        entityType: 'branch',
        entityId: saved.id,
        metadata: { changes: Object.keys(dto), isActive: saved.isActive },
      });
    }
    return BranchResponseDto.fromEntity(saved);
  }

  @Transactional()
  private async saveNewBranch(
    branch: ReturnType<BranchesRepository['create']>,
    actorUserId?: string,
  ): Promise<BranchResponseDto> {
    const saved = await this.branchesRepository.save(branch);
    if (actorUserId !== undefined) {
      await this.auditService.record({
        actorUserId,
        source: AuditSource.REST,
        action: 'create_branch',
        entityType: 'branch',
        entityId: saved.id,
        metadata: { name: saved.name, isActive: saved.isActive },
      });
    }
    return BranchResponseDto.fromEntity(saved);
  }
}
