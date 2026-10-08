import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Preserve valid existing grants while enabling account-wide OAuth revocation. */
export class HardenOAuthGrants1791474400000 implements MigrationInterface {
  name = 'HardenOAuthGrants1791474400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE users ADD COLUMN "authVersion" integer NOT NULL DEFAULT 0');
    await queryRunner.query(`
      ALTER TABLE oauth_grants
      ADD COLUMN "authVersion" integer,
      ADD COLUMN "familyId" uuid,
      ADD COLUMN "usedAt" timestamptz
    `);
    await queryRunner.query(`
      UPDATE oauth_grants grants SET "authVersion" = accounts."authVersion"
      FROM users accounts WHERE grants."userId" = accounts.id
    `);
    await queryRunner.query(`
      UPDATE oauth_grants SET "familyId" = gen_random_uuid()
      WHERE type IN ('ACCESS', 'REFRESH')
    `);
    await queryRunner.query(`
      CREATE INDEX idx_oauth_grants_user_client
      ON oauth_grants ("userId", "clientId", type, "expiresAt")
      WHERE "userId" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX idx_oauth_grants_family ON oauth_grants ("familyId")
      WHERE "familyId" IS NOT NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS idx_oauth_grants_family');
    await queryRunner.query('DROP INDEX IF EXISTS idx_oauth_grants_user_client');
    await queryRunner.query('ALTER TABLE oauth_grants DROP COLUMN "usedAt", DROP COLUMN "familyId", DROP COLUMN "authVersion"');
    await queryRunner.query('ALTER TABLE users DROP COLUMN "authVersion"');
  }
}
