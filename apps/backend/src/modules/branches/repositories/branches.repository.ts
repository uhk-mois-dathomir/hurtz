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

  /**
   * Hold a shared lock until the booking transaction commits so a concurrent
   * branch deactivation waits for the booking to finish.
   */
  private get readLock(): { readonly lock?: { readonly mode: 'pessimistic_read' } } {
    return this.txHost.isTransactionActive() ? { lock: { mode: 'pessimistic_read' } } : {};
  }

  findByName(name: string): Promise<Branch | null> {
    return this.repository.findOne({ where: { name }, ...this.readLock });
  }

  findByNameForUpdate(name: string): Promise<Branch | null> {
    return this.repository.findOne({
      where: { name },
      lock: { mode: 'pessimistic_write' },
    });
  }

  findById(id: string): Promise<Branch | null> {
    return this.repository.findOne({ where: { id }, ...this.readLock });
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
