import { DataSource, type DataSourceOptions } from 'typeorm';

/** Serialize migration runners when multiple backend instances start together. */
export async function initializeDataSource(options: DataSourceOptions): Promise<DataSource> {
  const source = new DataSource({ ...options, migrationsRun: false });
  await source.initialize();
  const runner = source.createQueryRunner();
  try {
    await runner.connect();
    await runner.query('SELECT pg_advisory_lock(145843, 20261011)');
    try {
      await source.runMigrations();
    } finally {
      await runner.query('SELECT pg_advisory_unlock(145843, 20261011)');
    }
  } catch (error: unknown) {
    await runner.release();
    await source.destroy();
    throw error;
  }
  await runner.release();
  return source;
}
