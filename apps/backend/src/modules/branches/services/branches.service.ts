import type { EntityManager } from 'typeorm';

import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { BranchResponseDto } from '../dto/branch-response.dto';
import { CreateBranchDto } from '../dto/create-branch.dto';
import { UpdateBranchDto } from '../dto/update-branch.dto';
import { BranchesRepository } from '../repositories/branches.repository';

@Injectable()
export class BranchesService {
  constructor(private readonly branchesRepository: BranchesRepository) {}

  async listActive(): Promise<BranchResponseDto[]> {
    const branches = await this.branchesRepository.findActive();
    return branches.map(BranchResponseDto.fromEntity);
  }

  async assertActive(name: string, manager?: EntityManager): Promise<void> {
    const branch = await this.branchesRepository.findByName(name.trim(), manager);
    if (branch === null || !branch.isActive) {
      throw new ConflictException('Branch does not exist or is inactive');
    }
  }

  async create(dto: CreateBranchDto): Promise<BranchResponseDto> {
    const name = dto.name.trim();
    if ((await this.branchesRepository.findByName(name)) !== null) {
      throw new ConflictException('Branch already exists');
    }

    const branch = this.branchesRepository.create(name);
    branch.address = dto.address?.trim() ?? null;
    branch.latitude = dto.latitude ?? null;
    branch.longitude = dto.longitude ?? null;

    return BranchResponseDto.fromEntity(
      await this.branchesRepository.save(branch),
    );
  }

  async update(
    name: string,
    dto: UpdateBranchDto,
  ): Promise<BranchResponseDto> {
    const branch = await this.branchesRepository.findByName(name);
    if (branch === null) {
      throw new NotFoundException('Branch not found');
    }

    if (dto.address !== undefined) {
      branch.address = dto.address.trim();
    }
    if (dto.latitude !== undefined) {
      branch.latitude = dto.latitude;
    }
    if (dto.longitude !== undefined) {
      branch.longitude = dto.longitude;
    }
    if (dto.isActive !== undefined) {
      branch.isActive = dto.isActive;
    }
    branch.updatedAt = new Date();

    return BranchResponseDto.fromEntity(
      await this.branchesRepository.save(branch),
    );
  }
}
