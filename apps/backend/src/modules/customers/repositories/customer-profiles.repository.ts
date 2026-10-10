import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { CustomerProfile } from '../entities/customer-profile.entity';

@Injectable()
export class CustomerProfilesRepository {
  constructor(
    @InjectRepository(CustomerProfile) private readonly repository: Repository<CustomerProfile>,
  ) {}
  findByUserId(userId: string): Promise<CustomerProfile | null> {
    return this.repository.findOneBy({ userId });
  }
  async lock(manager: EntityManager, userId: string): Promise<CustomerProfile> {
    const repository = manager.getRepository(CustomerProfile);
    await repository.createQueryBuilder().insert().values({ userId }).orIgnore().execute();
    return repository.findOneOrFail({ where: { userId }, lock: { mode: 'pessimistic_write' } });
  }
  save(manager: EntityManager, profile: CustomerProfile): Promise<CustomerProfile> {
    return manager.getRepository(CustomerProfile).save(profile);
  }
}
