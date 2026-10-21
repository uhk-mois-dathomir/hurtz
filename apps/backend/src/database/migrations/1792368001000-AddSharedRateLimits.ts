import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSharedRateLimits1792368001000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE rate_limit_windows (
      "keyHash" varchar(64) PRIMARY KEY, count integer NOT NULL,
      "expiresAt" timestamptz NOT NULL
    )`);
    await runner.query(
      'CREATE INDEX idx_rate_limit_windows_expiry ON rate_limit_windows ("expiresAt")',
    );
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE rate_limit_windows');
  }
}
