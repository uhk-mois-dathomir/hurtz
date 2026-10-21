import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import type { Repository } from 'typeorm';

import { Branch } from '../entities/branch.entity';

@Injectable()
export class BranchesRepository {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  private get repository(): Repository<Branch> {
    return this.txHost.tx.getRepository(Branch);
  }

  findByName(name: string): Promise<Branch | null> {
    if (this.txHost.isTransactionActive()) {
      // Hold a shared lock until the booking transaction commits.
      // A concurrent branch deactivation must wait for the booking to finish.
      return this.txHost.tx.getRepository(Branch).findOne({
        where: { name },
        lock: { mode: 'pessimistic_read' },
      });
    }
    return this.repository.findOne({ where: { name } });
  }

  findByNameForUpdate(name: string): Promise<Branch | null> {
    return this.txHost.tx.getRepository(Branch).findOne({
      where: { name },
      lock: { mode: 'pessimistic_write' },
    });
  }

  findById(id: string): Promise<Branch | null> {
    return this.repository.findOne({
      where: { id },
      ...(!this.txHost.isTransactionActive()
        ? {}
        : { lock: { mode: 'pessimistic_read' } as const }),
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
