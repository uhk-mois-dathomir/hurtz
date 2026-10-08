import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';

import { Branch } from '../entities/branch.entity';

@Injectable()
export class BranchesRepository {
  constructor(
    @InjectRepository(Branch)
    private readonly repository: Repository<Branch>,
  ) {}

  findByName(name: string, manager?: EntityManager): Promise<Branch | null> {
    return (manager?.getRepository(Branch) ?? this.repository).findOne({ where: { name } });
  }

  findActive(): Promise<Branch[]> {
    return this.repository.find({
      where: { isActive: true },
      order: { name: 'ASC' },
    });
  }

  async save(branch: Branch): Promise<Branch> {
    return this.repository.save(branch);
  }

  create(name: string): Branch {
    return this.repository.create({
      name,
      address: null,
      latitude: null,
      longitude: null,
      isActive: true,
    });
  }
}
