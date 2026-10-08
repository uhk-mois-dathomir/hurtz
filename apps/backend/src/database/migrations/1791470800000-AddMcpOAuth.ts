import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMcpOAuth1791470800000 implements MigrationInterface {
  name = 'AddMcpOAuth1791470800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE oauth_clients (
        "clientId" uuid PRIMARY KEY,
        "clientName" varchar(120) NOT NULL,
        "redirectUris" jsonb NOT NULL
      )
    `);
    await queryRunner.query(`
      CREATE TABLE oauth_grants (
        "tokenHash" char(64) PRIMARY KEY,
        type varchar(16) NOT NULL CHECK (type IN ('AUTH_REQUEST', 'CODE', 'ACCESS', 'REFRESH')),
        "clientId" uuid NOT NULL REFERENCES oauth_clients("clientId") ON DELETE CASCADE,
        "userId" uuid REFERENCES users(id) ON DELETE CASCADE,
        resource varchar(2048) NOT NULL,
        scope varchar(255) NOT NULL,
        "redirectUri" varchar(2048),
        "codeChallenge" varchar(128),
        state varchar(512),
        "expiresAt" timestamptz NOT NULL
      )
    `);
    await queryRunner.query('CREATE INDEX idx_oauth_grants_expiry ON oauth_grants ("expiresAt")');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE oauth_grants');
    await queryRunner.query('DROP TABLE oauth_clients');
  }
}
