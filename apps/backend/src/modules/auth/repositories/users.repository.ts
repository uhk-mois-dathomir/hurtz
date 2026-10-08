import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';

import { User, UserRole } from '../entities/user.entity';

interface CreateUserInput {
  readonly fullName: string;
  readonly email: string;
  readonly passwordHash: string;
  readonly role: UserRole;
}

@Injectable()
export class UsersRepository {
  constructor(
    @InjectRepository(User)
    private readonly repository: Repository<User>,
  ) {}

  findByEmail(email: string): Promise<User | null> {
    return this.repository.findOne({ where: { email } });
  }

  findById(id: string): Promise<User | null> {
    return this.repository.findOne({ where: { id } });
  }

  findByIdForUpdate(manager: EntityManager, id: string): Promise<User | null> {
    return manager.getRepository(User).findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
  }

  async save(user: User, manager?: EntityManager): Promise<User> {
    return (manager?.getRepository(User) ?? this.repository).save(user);
  }

  async create(input: CreateUserInput, manager?: EntityManager): Promise<User> {
    const repository = manager?.getRepository(User) ?? this.repository;
    const user = repository.create({
      ...input,
      isActive: true,
    });
    return repository.save(user);
  }
}
