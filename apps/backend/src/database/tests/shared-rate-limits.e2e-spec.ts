import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { ConfigService } from '@nestjs/config';
import { ServiceUnavailableException } from '@nestjs/common';
import { PostgresRateLimiter } from '../../common/security/postgres-rate-limiter';
import { environmentSchema } from '../../config/environment.schema';
import dataSource from '../data-source';
import { assertSafeE2eDatabase } from './test-database.guard';

describe('shared PostgreSQL rate limits', () => {
  const rule = { method: 'POST', path: '/test', limit: 10, windowMs: 60000 };
  let first: PostgresRateLimiter;
  let second: PostgresRateLimiter;
  before(async () => {
    assertSafeE2eDatabase();
    await dataSource.initialize();
    await dataSource.runMigrations();
    const config = new ConfigService(environmentSchema.parse(process.env));
    first = new PostgresRateLimiter(config);
    second = new PostgresRateLimiter(config);
    await Promise.all([first.onModuleInit(), second.onModuleInit()]);
  });
  beforeEach(async () => {
    await dataSource.query('TRUNCATE rate_limit_windows');
  });
  after(async () => {
    await Promise.all([first.onModuleDestroy(), second.onModuleDestroy()]);
    if (dataSource.isInitialized) await dataSource.destroy();
  });
  it('enforces one atomic budget across independent instances and concurrent requests', async () => {
    const results = await Promise.all(
      Array.from({ length: 30 }, (_, index) =>
        (index % 2 ? first : second).consume('same-account', rule),
      ),
    );
    assert.equal(results.filter((result) => result.status === 'allowed').length, 10);
    assert.equal((await first.consume('other-account', rule)).status, 'allowed');
    await first.onModuleDestroy();
    await first.onModuleInit();
    assert.equal((await first.consume('same-account', rule)).status, 'throttled');
  });
  it('resets expired windows without extending them on failed attempts', async () => {
    const shortRule = { ...rule, limit: 1, windowMs: 60000 };
    assert.equal((await first.consume('short', shortRule)).status, 'allowed');
    assert.equal((await second.consume('short', shortRule)).status, 'throttled');
    await dataSource.query(
      `UPDATE rate_limit_windows SET "expiresAt" = statement_timestamp() - interval '1 second'`,
    );
    assert.equal((await second.consume('short', shortRule)).status, 'allowed');
  });
  it('bounds storage without evicting live budgets and reclaims expired slots', async () => {
    await dataSource.query(`INSERT INTO rate_limit_windows ("keyHash", count, "expiresAt")
      SELECT md5(n::text) || md5('capacity' || n), 1, statement_timestamp() + interval '1 hour' FROM generate_series(1,20000) n`);
    assert.equal((await first.consume('new-key', rule)).status, 'throttled');
    assert.deepEqual(
      await dataSource.query('SELECT COUNT(*)::int AS count FROM rate_limit_windows'),
      [{ count: 20000 }],
    );
    await dataSource.query(
      `UPDATE rate_limit_windows SET "expiresAt" = statement_timestamp() - interval '1 second'`,
    );
    assert.equal((await second.consume('new-key', rule)).status, 'allowed');
    const counts: unknown = await dataSource.query(
      'SELECT COUNT(*)::int AS count FROM rate_limit_windows',
    );
    assert.deepEqual(counts, [{ count: 19001 }]);
  });

  it('does not fall back to an unlimited local budget when storage fails', async () => {
    await second.onModuleDestroy();
    try {
      await assert.rejects(() => second.consume('closed-pool', rule), ServiceUnavailableException);
    } finally {
      await second.onModuleInit();
    }
  });
});
