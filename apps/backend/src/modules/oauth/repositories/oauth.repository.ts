import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, type EntityManager, type Repository } from 'typeorm';

import { OAuthClient } from '../entities/oauth-client.entity';
import { OAuthGrant, OAuthGrantType } from '../entities/oauth-grant.entity';

@Injectable()
export class OAuthRepository {
  constructor(
    @InjectRepository(OAuthClient) private readonly clients: Repository<OAuthClient>,
    @InjectRepository(OAuthGrant) private readonly grants: Repository<OAuthGrant>,
    private readonly dataSource: DataSource,
  ) {}

  findClient(clientId: string): Promise<OAuthClient | null> {
    return this.clients.findOneBy({ clientId });
  }

  saveClient(client: OAuthClient): Promise<OAuthClient> {
    return this.clients.save(client);
  }

  saveGrant(grant: OAuthGrant, manager?: EntityManager): Promise<OAuthGrant> {
    return (manager?.getRepository(OAuthGrant) ?? this.grants).save(grant);
  }

  findGrant(type: OAuthGrantType, tokenHash: string): Promise<OAuthGrant | null> {
    return this.grants.findOneBy({ type, tokenHash });
  }

  async consumeGrant(
    type: OAuthGrantType,
    tokenHash: string,
    manager: EntityManager,
  ): Promise<OAuthGrant | null> {
    const repository = manager.getRepository(OAuthGrant);
    const grant = await repository.findOne({
      where: { type, tokenHash },
      lock: { mode: 'pessimistic_write' },
    });
    if (grant === null || grant.expiresAt.getTime() <= Date.now()) return null;
    await repository.remove(grant);
    return grant;
  }

  async deleteGrant(type: OAuthGrantType, tokenHash: string): Promise<void> {
    await this.grants.delete({ type, tokenHash });
  }

  async deleteExpired(now: Date): Promise<number> {
    const result = await this.grants.createQueryBuilder()
      .delete()
      .where('"expiresAt" <= :now', { now })
      .execute();
    return result.affected ?? 0;
  }

  transaction<T>(operation: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.dataSource.transaction(operation);
  }
}
