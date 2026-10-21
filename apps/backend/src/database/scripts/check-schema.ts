import { z } from 'zod';
import { type DataSource, type QueryRunner } from 'typeorm';
import dataSource from '../data-source';

function quoteIdentifier(value: string): string {
  return '"' + value.replaceAll('"', '""') + '"';
}

async function constraintDefinitions(
  runner: QueryRunner,
  table: string,
): Promise<Map<string, string>> {
  const rows: unknown = await runner.query(
    `SELECT conname, pg_get_constraintdef(oid, true) AS definition FROM pg_constraint
      WHERE conrelid = $1::regclass AND contype IN ('c', 'x')`,
    [table],
  );
  if (!Array.isArray(rows)) throw new Error('Unexpected PostgreSQL constraint metadata');
  return new Map(
    rows.map((row: unknown) => {
      if (
        typeof row !== 'object' ||
        row === null ||
        !('conname' in row) ||
        !('definition' in row) ||
        typeof row.conname !== 'string' ||
        typeof row.definition !== 'string'
      )
        throw new Error('Invalid constraint metadata');
      return [row.conname, row.definition];
    }),
  );
}

/** TypeORM compares CHECK names, so also compare their PostgreSQL-normalized expressions. */
export async function findSchemaDifferences(source: DataSource): Promise<string[]> {
  const sql = await source.driver.createSchemaBuilder().log();
  const differences = sql.upQueries.map((query) => query.query);
  const runner = source.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    for (const metadata of source.entityMetadatas) {
      const table = `${quoteIdentifier(metadata.schema ?? 'public')}.${quoteIdentifier(metadata.tableName)}`;
      const indexRows: unknown = await runner.query(
        'SELECT indexname FROM pg_indexes WHERE schemaname = $1 AND tablename = $2',
        [metadata.schema ?? 'public', metadata.tableName],
      );
      const indexNames = new Set(
        z
          .array(z.object({ indexname: z.string() }))
          .parse(indexRows)
          .map((row) => row.indexname),
      );
      for (const index of metadata.indices) {
        if (!indexNames.has(index.name)) {
          differences.push(`${metadata.tableName}.${index.name}: index missing from database`);
        }
      }
      const expectedTable = quoteIdentifier('hurtz_schema_check');
      await runner.query(`CREATE TEMP TABLE ${expectedTable} (LIKE ${table}) ON COMMIT DROP`);
      for (const check of metadata.checks) {
        await runner.query(
          `ALTER TABLE ${expectedTable} ADD CONSTRAINT ${quoteIdentifier(check.name)} CHECK (${check.expression})`,
        );
      }
      for (const exclusion of metadata.exclusions) {
        await runner.query(
          `ALTER TABLE ${expectedTable} ADD CONSTRAINT ${quoteIdentifier(exclusion.name)} EXCLUDE ${exclusion.expression}`,
        );
      }
      const actual = await constraintDefinitions(runner, table);
      const expected = await constraintDefinitions(runner, expectedTable);
      for (const [name, definition] of expected) {
        if (actual.get(name) !== definition)
          differences.push(
            `${metadata.tableName}.${name}: expected ${definition}; actual ${actual.get(name) ?? 'missing'}`,
          );
      }
      for (const name of actual.keys()) {
        if (!expected.has(name))
          differences.push(`${metadata.tableName}.${name}: missing from entity metadata`);
      }
      await runner.query(`DROP TABLE ${expectedTable}`);
    }
    return differences;
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

async function checkSchema(): Promise<void> {
  await dataSource.initialize();
  try {
    const differences = await findSchemaDifferences(dataSource);
    if (differences.length > 0) {
      for (const difference of differences) console.error(difference);
      throw new Error(`Entities differ from database schema (${differences.length} differences)`);
    }
    console.log(
      'Entity metadata matches the migrated database schema, including CHECK and EXCLUDE expressions.',
    );
  } finally {
    await dataSource.destroy();
  }
}
if (require.main === module) {
  void checkSchema().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
