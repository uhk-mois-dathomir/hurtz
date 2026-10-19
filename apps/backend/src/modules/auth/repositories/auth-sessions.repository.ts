import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import type { Repository } from 'typeorm';

import { AuthSession } from '../entities/auth-session.entity';

@Injectable()
export class AuthSessionsRepository {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  private get repository(): Repository<AuthSession> {
    return this.txHost.tx.getRepository(AuthSession);
  }

  async create(userId: string, tokenHash: string, expiresAt: Date): Promise<AuthSession> {
    const repository = this.repository;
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

  async deleteByUserId(userId: string): Promise<void> {
    await this.repository.delete({ userId });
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
