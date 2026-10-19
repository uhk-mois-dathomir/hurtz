import { DataSource, MigrationExecutor, type DataSourceOptions } from 'typeorm';
import { z } from 'zod';

const timeoutSettingsSchema = z
  .array(z.object({ statement: z.string(), lock: z.string() }))
  .length(1);

/** Serialize migration runners when multiple backend instances start together. */
export async function initializeDataSource(options: DataSourceOptions): Promise<DataSource> {
  const source = new DataSource({ ...options, migrationsRun: false });
  await source.initialize();
  const runner = source.createQueryRunner();
  try {
    await runner.connect();
    const settings: unknown = await runner.query(
      `SELECT current_setting('statement_timeout') AS statement, current_setting('lock_timeout') AS lock`,
    );
    const [timeouts] = timeoutSettingsSchema.parse(settings);
    if (timeouts === undefined) throw new Error('Missing database timeout settings');
    // Migrations and their advisory-lock wait may exceed request timeouts.
    await runner.query(
      `SELECT set_config('statement_timeout', '0', false), set_config('lock_timeout', '0', false)`,
    );
    try {
      await runner.query('SELECT pg_advisory_lock(145843, 20261011)');
      try {
        // Reuse the locked connection; startup also works with DB_POOL_MAX=1.
        const executor = new MigrationExecutor(source, runner);
        executor.transaction = options.migrationsTransactionMode ?? 'all';
        await executor.executePendingMigrations();
      } finally {
        await runner.query('SELECT pg_advisory_unlock(145843, 20261011)');
      }
    } finally {
      await runner.query(
        `SELECT set_config('statement_timeout', $1, false), set_config('lock_timeout', $2, false)`,
        [timeouts.statement, timeouts.lock],
      );
    }
  } catch (error: unknown) {
    await runner.release();
    await source.destroy();
    throw error;
  }
  await runner.release();
  return source;
}
