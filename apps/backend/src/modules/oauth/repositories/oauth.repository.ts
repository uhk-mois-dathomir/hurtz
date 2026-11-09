import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import { type Repository } from 'typeorm';

import { OAuthClient } from '../entities/oauth-client.entity';
import { OAuthGrant, OAuthGrantType } from '../entities/oauth-grant.entity';

@Injectable()
export class OAuthRepository {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  private get clients(): Repository<OAuthClient> {
    return this.txHost.tx.getRepository(OAuthClient);
  }

  private get grants(): Repository<OAuthGrant> {
    return this.txHost.tx.getRepository(OAuthGrant);
  }

  findClient(clientId: string): Promise<OAuthClient | null> {
    return this.clients.findOneBy({ clientId });
  }

  saveClient(client: OAuthClient): Promise<OAuthClient> {
    return this.clients.save(client);
  }

  saveGrant(grant: OAuthGrant): Promise<OAuthGrant> {
    return this.grants.save(grant);
  }

  findGrant(type: OAuthGrantType, tokenHash: string): Promise<OAuthGrant | null> {
    return this.grants.findOneBy({ type, tokenHash });
  }

  async lockClientForUser(userId: string, clientId: string): Promise<void> {
    // Serialize token writes and revocation across different tokens for the same app.
    await this.txHost.tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
      `hurtz-oauth:${userId}:${clientId}`,
    ]);
  }

  async findGrantForUpdate(type: OAuthGrantType, tokenHash: string): Promise<OAuthGrant | null> {
    const candidate = await this.findGrant(type, tokenHash);
    if (candidate === null) return null;
    if (candidate.userId !== null)
      await this.lockClientForUser(candidate.userId, candidate.clientId);
    return this.txHost.tx.getRepository(OAuthGrant).findOne({
      where: { type, tokenHash },
      lock: { mode: 'pessimistic_write' },
    });
  }

  async consumeGrant(type: OAuthGrantType, tokenHash: string): Promise<OAuthGrant | null> {
    const repository = this.txHost.tx.getRepository(OAuthGrant);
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

  async revokeClientForUser(userId: string, clientId: string): Promise<void> {
    await this.grants.delete({ userId, clientId });
  }

  async revokeFamily(familyId: string, userId: string, clientId: string): Promise<void> {
    await this.txHost.tx.getRepository(OAuthGrant).delete({ familyId, userId, clientId });
  }

  async deleteGrant(type: OAuthGrantType, tokenHash: string): Promise<void> {
    await this.grants.delete({ type, tokenHash });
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
    const rows: unknown = await this.txHost.tx.query(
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
}
