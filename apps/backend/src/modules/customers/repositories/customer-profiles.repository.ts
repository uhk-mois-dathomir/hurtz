import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import { In, type Repository } from 'typeorm';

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

  findByUserIds(userIds: readonly string[]): Promise<CustomerProfile[]> {
    if (userIds.length === 0) return Promise.resolve([]);
    return this.repository.findBy({ userId: In([...userIds]) });
  }

  async findUserIdsByPhone(query: string): Promise<string[]> {
    const trimmed = query.trim();
    if (trimmed === '') return [];
    const escaped = trimmed.replace(/[\\%_]/g, (character) => `\\${character}`);
    const digitsOnly = trimmed.replace(/[^0-9+]/g, '');
    const builder = this.repository
      .createQueryBuilder('profile')
      .select('profile.userId', 'userId')
      .where('profile.phone IS NOT NULL');
    if (digitsOnly.length >= 2) {
      const escapedDigits = digitsOnly.replace(/[\\%_]/g, (character) => `\\${character}`);
      builder.andWhere(
        "(profile.phone ILIKE :pattern ESCAPE '\\' OR regexp_replace(profile.phone, '[^0-9+]', '', 'g') ILIKE :digitPattern ESCAPE '\\')",
        { pattern: `%${escaped}%`, digitPattern: `%${escapedDigits}%` },
      );
    } else {
      builder.andWhere("profile.phone ILIKE :pattern ESCAPE '\\'", { pattern: `%${escaped}%` });
    }
    const rows = await builder.getRawMany<{ userId: string }>();
    return rows.map((row) => row.userId);
  }

  async lock(userId: string): Promise<CustomerProfile> {
    const repository = this.repository;
    await repository.createQueryBuilder().insert().values({ userId }).orIgnore().execute();
    return repository.findOneOrFail({ where: { userId }, lock: { mode: 'pessimistic_write' } });
  }

  save(profile: CustomerProfile): Promise<CustomerProfile> {
    return this.repository.save(profile);
  }
}
