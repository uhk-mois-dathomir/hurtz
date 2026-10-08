import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';

import { AuthSession } from '../entities/auth-session.entity';

@Injectable()
export class AuthSessionsRepository {
  constructor(
    @InjectRepository(AuthSession)
    private readonly repository: Repository<AuthSession>,
  ) {}

  async create(
    userId: string,
    tokenHash: string,
    expiresAt: Date,
    manager?: EntityManager,
  ): Promise<AuthSession> {
    const repository = manager?.getRepository(AuthSession) ?? this.repository;
    const session = repository.create({
      userId,
      tokenHash,
      expiresAt,
    });
    return repository.save(session);
  }

  findByTokenHash(tokenHash: string): Promise<AuthSession | null> {
    return this.repository.findOne({
      where: { tokenHash },
      relations: { user: true },
    });
  }

  async deleteByTokenHash(tokenHash: string): Promise<void> {
    await this.repository.delete({ tokenHash });
  }

  async deleteByUserId(userId: string, manager?: EntityManager): Promise<void> {
    await (manager?.getRepository(AuthSession) ?? this.repository).delete({ userId });
  }

  async deleteExpired(now: Date): Promise<number> {
    const result = await this.repository
      .createQueryBuilder()
      .delete()
      .where('"expiresAt" <= :now', { now })
      .execute();
    return result.affected ?? 0;
  }
}
