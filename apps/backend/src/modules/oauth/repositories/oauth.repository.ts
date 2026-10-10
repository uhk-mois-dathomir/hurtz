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

  findGrantForUpdate(
    type: OAuthGrantType,
    tokenHash: string,
    manager: EntityManager,
  ): Promise<OAuthGrant | null> {
    return manager.getRepository(OAuthGrant).findOne({
      where: { type, tokenHash },
      lock: { mode: 'pessimistic_write' },
    });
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
    if (type === OAuthGrantType.REFRESH) {
      // Keep spent refresh grants to detect replay. Row lock serializes refreshes.
      if (grant.usedAt === null) await repository.update({ tokenHash }, { usedAt: new Date() });
    } else {
      await repository.remove(grant);
    }
    return grant;
  }

  listConnectedClients(userId: string): Promise<OAuthClient[]> {
    return this.clients
      .createQueryBuilder('client')
      .innerJoin(OAuthGrant, 'grant', 'grant.clientId = client.clientId')
      .where('grant.userId = :userId', { userId })
      .andWhere('grant.type IN (:...types)', {
        types: [OAuthGrantType.ACCESS, OAuthGrantType.REFRESH],
      })
      .andWhere('grant.expiresAt > :now', { now: new Date() })
      .distinct(true)
      .orderBy('client.clientName', 'ASC')
      .getMany();
  }

  async revokeClientForUser(
    userId: string,
    clientId: string,
    manager?: EntityManager,
  ): Promise<void> {
    await (manager?.getRepository(OAuthGrant) ?? this.grants).delete({ userId, clientId });
  }

  async revokeFamily(
    manager: EntityManager,
    familyId: string,
    userId: string,
    clientId: string,
  ): Promise<void> {
    await manager.getRepository(OAuthGrant).delete({ familyId, userId, clientId });
  }

  async deleteGrant(
    type: OAuthGrantType,
    tokenHash: string,
    manager?: EntityManager,
  ): Promise<void> {
    await (manager?.getRepository(OAuthGrant) ?? this.grants).delete({ type, tokenHash });
  }

  async deleteExpired(now: Date): Promise<number> {
    const result = await this.grants
      .createQueryBuilder()
      .delete()
      .where('"expiresAt" <= :now', { now })
      .execute();
    return result.affected ?? 0;
  }

  async deleteOrphanedClients(cutoff: Date, limit: number): Promise<number> {
    const rows: unknown = await this.dataSource.query(
      `
      WITH candidates AS (
        SELECT client."clientId"
        FROM oauth_clients client
        WHERE client."createdAt" < $1
          AND NOT EXISTS (
            SELECT 1 FROM oauth_grants authorization_grant
            WHERE authorization_grant."clientId" = client."clientId"
          )
        ORDER BY client."createdAt", client."clientId"
        LIMIT $2
        FOR UPDATE OF client SKIP LOCKED
      ), deleted AS (
        DELETE FROM oauth_clients client
        USING candidates
        WHERE client."clientId" = candidates."clientId"
        RETURNING client."clientId"
      )
      SELECT count(*)::integer AS count FROM deleted
    `,
      [cutoff, limit],
    );
    if (!Array.isArray(rows)) throw new Error('Unexpected OAuth cleanup result');
    const result: unknown = rows[0];
    if (
      typeof result !== 'object' ||
      result === null ||
      !('count' in result) ||
      typeof result.count !== 'number'
    ) {
      throw new Error('Unexpected OAuth cleanup count');
    }
    return result.count;
  }

  transaction<T>(operation: (manager: EntityManager) => Promise<T>): Promise<T> {
    return this.dataSource.transaction(operation);
  }
}
