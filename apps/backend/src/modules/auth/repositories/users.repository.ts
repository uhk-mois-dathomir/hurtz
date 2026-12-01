import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import { In, type Repository, type SelectQueryBuilder } from 'typeorm';

import { User, UserRole } from '../entities/user.entity';

export interface CustomerAccount {
  readonly id: string;
  readonly fullName: string;
  readonly email: string;
  readonly isActive: boolean;
  readonly createdAt: Date;
}

export interface CustomerAccountFilter {
  readonly query?: string;
  readonly page: number;
  readonly limit: number;
  readonly includeTotal: boolean;
}

const CUSTOMER_ACCOUNT_COLUMNS = [
  'user.id',
  'user.fullName',
  'user.email',
  'user.isActive',
  'user.createdAt',
] as const;

interface CreateUserInput {
  readonly fullName: string;
  readonly email: string;
  readonly passwordHash: string;
  readonly role: UserRole;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

@Injectable()
export class UsersRepository {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  private get repository(): Repository<User> {
    return this.txHost.tx.getRepository(User);
  }

  async findIdentities(
    ids: readonly string[],
  ): Promise<{ id: string; fullName: string; email: string }[]> {
    if (ids.length === 0) return [];
    return this.repository.find({
      select: { id: true, fullName: true, email: true },
      where: { id: In([...ids]) },
    });
  }

  findCustomers(filter: CustomerAccountFilter): Promise<CustomerAccount[]> {
    return this.customerQuery(filter.query)
      .select([...CUSTOMER_ACCOUNT_COLUMNS])
      .orderBy('user.fullName', 'ASC')
      .addOrderBy('user.id', 'ASC')
      .skip((filter.page - 1) * filter.limit)
      .take(filter.limit + (filter.includeTotal ? 0 : 1))
      .getMany();
  }

  countCustomers(query?: string): Promise<number> {
    return this.customerQuery(query).getCount();
  }

  findCustomer(id: string): Promise<CustomerAccount | null> {
    return this.customerQuery()
      .select([...CUSTOMER_ACCOUNT_COLUMNS])
      .andWhere('user.id = :id', { id })
      .getOne();
  }

  private customerQuery(query?: string): SelectQueryBuilder<User> {
    const builder = this.repository
      .createQueryBuilder('user')
      .where('user.role = :role', { role: UserRole.CUSTOMER });
    const searchText = query?.trim();
    if (searchText) {
      builder.andWhere("(user.fullName || ' ' || user.email) ILIKE :searchText ESCAPE '\\'", {
        searchText: `%${escapeLikePattern(searchText)}%`,
      });
    }
    return builder;
  }

  findByEmail(email: string): Promise<User | null> {
    return this.repository.findOne({ where: { email } });
  }

  findById(id: string): Promise<User | null> {
    return this.repository.findOne({ where: { id } });
  }

  findByIdForUpdate(id: string): Promise<User | null> {
    return this.repository.findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
  }

  async save(user: User): Promise<User> {
    return this.repository.save(user);
  }

  async create(input: CreateUserInput): Promise<User> {
    const repository = this.repository;
    const user = repository.create({
      ...input,
      isActive: true,
    });
    return repository.save(user);
  }
}
