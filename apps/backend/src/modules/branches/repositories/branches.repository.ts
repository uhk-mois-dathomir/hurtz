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
    if (manager !== undefined) {
      // Hold a shared lock until the booking transaction commits.
      // A concurrent branch deactivation must wait for the booking to finish.
      return manager.getRepository(Branch).findOne({
        where: { name },
        lock: { mode: 'pessimistic_read' },
      });
    }
    return this.repository.findOne({ where: { name } });
  }

  findByNameForUpdate(manager: EntityManager, name: string): Promise<Branch | null> {
    return manager.getRepository(Branch).findOne({
      where: { name },
      lock: { mode: 'pessimistic_write' },
    });
  }

  findById(id: string, manager?: EntityManager): Promise<Branch | null> {
    return (manager?.getRepository(Branch) ?? this.repository).findOne({
      where: { id },
      ...(manager === undefined ? {} : { lock: { mode: 'pessimistic_read' } as const }),
    });
  }

  /** Administration must also see deactivated branches so they can be restored. */
  findAll(): Promise<Branch[]> {
    return this.repository.find({ order: { name: 'ASC' } });
  }

  findActive(): Promise<Branch[]> {
    return this.repository.find({
      where: { isActive: true },
      order: { name: 'ASC' },
    });
  }

  async save(branch: Branch, manager?: EntityManager): Promise<Branch> {
    return (manager?.getRepository(Branch) ?? this.repository).save(branch);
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
