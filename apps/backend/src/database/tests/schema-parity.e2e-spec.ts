import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import dataSource from '../data-source';
import { findSchemaDifferences } from '../scripts/check-schema';
import { assertSafeE2eDatabase } from './test-database.guard';

describe('migration and entity schema parity', () => {
  before(async () => {
    assertSafeE2eDatabase();
    await dataSource.initialize();
    await dataSource.runMigrations();
  });
  after(async () => {
    if (dataSource.isInitialized) await dataSource.destroy();
  });
  it('matches columns, defaults, foreign keys, indexes and normalized CHECK/EXCLUDE expressions', async () => {
    assert.deepEqual(await findSchemaDifferences(dataSource), []);
  });
});
