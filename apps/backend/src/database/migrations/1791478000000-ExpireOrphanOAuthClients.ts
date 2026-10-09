import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ExpireOrphanOAuthClients1791478000000 implements MigrationInterface {
  name = 'ExpireOrphanOAuthClients1791478000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE oauth_clients ADD COLUMN "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP');
    await queryRunner.query('CREATE INDEX idx_oauth_clients_created_at ON oauth_clients ("createdAt", "clientId")');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS idx_oauth_clients_created_at');
    await queryRunner.query('ALTER TABLE oauth_clients DROP COLUMN "createdAt"');
  }
}
