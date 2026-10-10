import { DataSource } from 'typeorm';
import dataSource from '../data-source';

async function prepareTestDatabase(): Promise<void> {
  if (dataSource.options.type !== 'postgres') throw new Error('Expected PostgreSQL');
  const connection = new DataSource({
    ...dataSource.options,
    database: 'postgres',
    entities: [],
    migrations: [],
  });
  await connection.initialize();
  try {
    const rows: unknown = await connection.query(
      "SELECT datname FROM pg_database WHERE datname = 'hurtz_test'",
    );
    if (Array.isArray(rows) && rows.length === 0)
      await connection.query('CREATE DATABASE hurtz_test');
  } finally {
    await connection.destroy();
  }
}
void prepareTestDatabase().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
