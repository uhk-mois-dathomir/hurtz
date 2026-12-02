import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';

import type { QueryRunner } from 'typeorm';
import { z } from 'zod';

import { foldSearchText, foldedSearchColumn } from '../../common/database/search-text';
import dataSource from '../data-source';
import { NormalizeVehicleSearch1796169602000 } from '../migrations/1796169602000-NormalizeVehicleSearch';
import { assertSafeE2eDatabase } from './test-database.guard';

const indexedSearches = [
  { index: 'idx_vehicles_search_trgm', expression: "make || ' ' || model" },
  {
    index: 'idx_vehicles_fleet_search_trgm',
    expression: `make || ' ' || model || ' ' || "registrationPlate" || ' ' || vin`,
  },
];

describe('vehicle search normalization and expression indexes on PostgreSQL', () => {
  let runner: QueryRunner;
  before(async () => {
    assertSafeE2eDatabase();
    await dataSource.initialize();
    await dataSource.runMigrations();
  });
  beforeEach(async () => {
    runner = dataSource.createQueryRunner();
    await runner.startTransaction();
  });
  afterEach(async () => {
    await runner.rollbackTransaction();
    await runner.release();
  });
  after(async () => {
    if (dataSource.isInitialized) await dataSource.destroy();
  });

  it('normalizes Latin text identically in PostgreSQL and JavaScript', async () => {
    for (const input of [
      'Citroën',
      'Citroen',
      'CITROËN',
      'Citroe\u0308n',
      'ŠKODA Žluťoučký',
      'Mégane',
    ]) {
      const rows: unknown = await runner.query(
        `SELECT ${foldedSearchColumn('$1::text')} AS folded`,
        [input],
      );
      assert.deepEqual(rows, [{ folded: foldSearchText(input) }]);
    }
  });

  it('can use the matching trigram indexes for public and fleet search predicates', async () => {
    // Check GIN eligibility in isolation: on an empty fleet the planner otherwise favors
    // the tiny partial VIN index. All DDL and planner settings roll back after this test.
    await runner.query('DROP INDEX idx_vehicles_vin');
    await runner.query('SET LOCAL enable_seqscan = off');
    await runner.query('SET LOCAL enable_indexscan = off');
    for (const search of indexedSearches) {
      const plan: unknown = await runner.query(
        `EXPLAIN (FORMAT JSON) SELECT id FROM vehicles WHERE ${foldedSearchColumn(search.expression)} LIKE $1`,
        ['%citroen%'],
      );
      assert.ok(
        JSON.stringify(plan).includes(search.index),
        `Expected usable index ${search.index}: ${JSON.stringify(plan)}`,
      );
    }
  });

  it('restores the original index on rollback and can migrate forward again', async () => {
    const migration = new NormalizeVehicleSearch1796169602000();
    await migration.down(runner);
    const previous: unknown = await runner.query(
      `SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'vehicles' AND indexname LIKE '%search_trgm' ORDER BY indexname`,
    );
    const definitions = z
      .array(z.object({ indexname: z.string(), indexdef: z.string() }))
      .parse(previous);
    assert.deepEqual(
      definitions.map((index) => index.indexname),
      ['idx_vehicles_search_trgm'],
    );
    assert.ok(!definitions[0]!.indexdef.includes('normalize'));
    await migration.up(runner);
    const restored: unknown = await runner.query(
      `SELECT indexname FROM pg_indexes WHERE tablename = 'vehicles' AND indexname LIKE '%search_trgm' ORDER BY indexname`,
    );
    assert.deepEqual(restored, [
      { indexname: 'idx_vehicles_fleet_search_trgm' },
      { indexname: 'idx_vehicles_search_trgm' },
    ]);
  });
});
