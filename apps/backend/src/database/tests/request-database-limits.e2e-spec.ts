import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { type DataSource, QueryFailedError } from 'typeorm';

import dataSource from '../data-source';
import { initializeDataSource } from '../initialize-data-source';
import { assertSafeE2eDatabase } from './test-database.guard';

function hasSqlState(code: string): (error: unknown) => boolean {
  return (error) => {
    assert.ok(error instanceof QueryFailedError);
    const driver: unknown = error.driverError;
    assert.ok(typeof driver === 'object' && driver !== null && 'code' in driver);
    assert.equal(driver.code, code);
    return true;
  };
}

describe('request SQL timeouts and single-connection startup', () => {
  let source: DataSource;
  before(async () => {
    assertSafeE2eDatabase();
    source = await initializeDataSource({
      ...dataSource.options,
      extra: {
        max: 1,
        connectionTimeoutMillis: 2000,
        statement_timeout: 400,
        lock_timeout: 100,
        options: '-c hurtz.business_time_zone=America/Los_Angeles',
      },
    });
    await dataSource.initialize();
  });
  after(async () => {
    if (source?.isInitialized) await source.destroy();
    if (dataSource.isInitialized) await dataSource.destroy();
  });

  it('restores request limits after running migrations on the same connection', async () => {
    assert.deepEqual(
      await source.query(`SELECT current_setting('statement_timeout') AS statement,
      current_setting('lock_timeout') AS lock, current_setting('hurtz.business_time_zone') AS zone`),
      [{ statement: '400ms', lock: '100ms', zone: 'America/Los_Angeles' }],
    );
    await assert.rejects(() => source.query('SELECT pg_sleep(1)'), hasSqlState('57014'));
    assert.deepEqual(await source.query('SELECT 1 AS ok'), [{ ok: 1 }]);
  });

  it('cancels a conflicting lock wait and keeps the pool usable', async () => {
    const blocker = dataSource.createQueryRunner();
    await blocker.connect();
    try {
      await blocker.query('SELECT pg_advisory_lock(145844, 20261019)');
      await assert.rejects(
        () => source.query('SELECT pg_advisory_xact_lock(145844, 20261019)'),
        hasSqlState('55P03'),
      );
    } finally {
      await blocker.query('SELECT pg_advisory_unlock(145844, 20261019)');
      await blocker.release();
    }
    assert.deepEqual(await source.query('SELECT 1 AS ok'), [{ ok: 1 }]);
  });
});
