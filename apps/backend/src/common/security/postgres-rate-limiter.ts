import { createHash } from 'node:crypto';
import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, type EntityManager } from 'typeorm';
import { z } from 'zod';
import type { RateLimitDecision, RateLimitRule, RateLimiter } from './rate-limit';

const MAX_COUNTERS = 20_000;
const rowsSchema = z.array(z.object({ count: z.number().int(), retry: z.number() }));
const UPDATE_WINDOW = `SET count = CASE WHEN rate_limit_windows."expiresAt" <= statement_timestamp()
  THEN 1 ELSE LEAST(rate_limit_windows.count + 1, $2 + 1) END,
  "expiresAt" = CASE WHEN rate_limit_windows."expiresAt" <= statement_timestamp()
  THEN statement_timestamp() + $3 * interval '1 millisecond' ELSE rate_limit_windows."expiresAt" END`;
const RETURN_WINDOW = `RETURNING count, GREATEST(1, CEIL(EXTRACT(EPOCH FROM ("expiresAt" - statement_timestamp()))))::float8 AS retry`;

@Injectable()
export class PostgresRateLimiter implements RateLimiter, OnModuleInit, OnModuleDestroy {
  private readonly source: DataSource;

  constructor(config: ConfigService) {
    // A separate, bounded pool prevents nested MCP/domain transactions from
    // starving admission checks, including when the main pool has one connection.
    this.source = new DataSource({
      type: 'postgres',
      host: config.getOrThrow<string>('DB_HOST'),
      port: config.getOrThrow<number>('DB_PORT'),
      username: config.getOrThrow<string>('DB_USERNAME'),
      password: config.getOrThrow<string>('DB_PASSWORD'),
      database: config.getOrThrow<string>('DB_NAME'),
      synchronize: false,
      entities: [],
      extra: {
        max: 2,
        connectionTimeoutMillis: 2000,
        idleTimeoutMillis: 30000,
        lock_timeout: 1000,
        statement_timeout: 2000,
      },
    });
  }

  async onModuleInit(): Promise<void> {
    await this.source.initialize();
  }
  async onModuleDestroy(): Promise<void> {
    if (this.source.isInitialized) await this.source.destroy();
  }

  async consume(key: string, rule: RateLimitRule): Promise<RateLimitDecision> {
    const keyHash = createHash('sha256').update(`${rule.method} ${rule.path} ${key}`).digest('hex');
    const parameters = [keyHash, rule.limit, rule.windowMs];
    try {
      const updated: unknown = await this.source.query(
        `WITH updated AS (UPDATE rate_limit_windows ${UPDATE_WINDOW} WHERE "keyHash" = $1 ${RETURN_WINDOW}) SELECT count, retry FROM updated`,
        parameters,
      );
      let rows = rowsSchema.parse(updated);
      if (rows.length === 0) {
        rows = await this.source.transaction(async (manager: EntityManager) => {
          // Only new keys need the capacity lock. Separate READ COMMITTED
          // statements observe preceding insertions after acquiring that lock.
          await manager.query('SELECT pg_advisory_xact_lock(145845, 20261019)');
          await manager.query(`DELETE FROM rate_limit_windows WHERE "keyHash" IN (
            SELECT "keyHash" FROM rate_limit_windows WHERE "expiresAt" <= statement_timestamp() LIMIT 1000 FOR UPDATE SKIP LOCKED)`);
          const inserted: unknown = await manager.query(
            `INSERT INTO rate_limit_windows ("keyHash", count, "expiresAt")
            SELECT $1, 1, statement_timestamp() + $3 * interval '1 millisecond'
            WHERE (SELECT COUNT(*) FROM rate_limit_windows) < ${MAX_COUNTERS}
            ON CONFLICT ("keyHash") DO UPDATE ${UPDATE_WINDOW} ${RETURN_WINDOW}`,
            parameters,
          );
          return rowsSchema.parse(inserted);
        });
      }
      const row = rows[0];
      if (row === undefined) return { status: 'throttled', retryAfterSeconds: 1 };
      return row.count <= rule.limit
        ? { status: 'allowed' }
        : { status: 'throttled', retryAfterSeconds: row.retry };
    } catch {
      // Storage failure must never silently grant an unlimited budget.
      throw new ServiceUnavailableException('Rate limiting is temporarily unavailable');
    }
  }
}
