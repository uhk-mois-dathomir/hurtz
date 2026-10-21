import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { CustomerProfile } from '../entities/customer-profile.entity';

@Injectable()
export class CustomerProfilesRepository {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  private get repository(): Repository<CustomerProfile> {
    return this.txHost.tx.getRepository(CustomerProfile);
  }

  findByUserId(userId: string): Promise<CustomerProfile | null> {
    return this.repository.findOneBy({ userId });
  }
  async lock(userId: string): Promise<CustomerProfile> {
    const repository = this.txHost.tx.getRepository(CustomerProfile);
    await repository.createQueryBuilder().insert().values({ userId }).orIgnore().execute();
    return repository.findOneOrFail({ where: { userId }, lock: { mode: 'pessimistic_write' } });
  }
  save(profile: CustomerProfile): Promise<CustomerProfile> {
    return this.txHost.tx.getRepository(CustomerProfile).save(profile);
  }
}
