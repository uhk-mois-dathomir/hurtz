import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import { In, type Repository } from 'typeorm';

import { User, UserRole } from '../entities/user.entity';

interface CreateUserInput {
  readonly fullName: string;
  readonly email: string;
  readonly passwordHash: string;
  readonly role: UserRole;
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
