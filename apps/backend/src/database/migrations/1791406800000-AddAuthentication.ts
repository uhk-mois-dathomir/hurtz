import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAuthentication1791406800000 implements MigrationInterface {
  name = 'AddAuthentication1791406800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'CREATE TABLE users (' +
        'id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ' +
        '"fullName" varchar(120) NOT NULL, ' +
        'email varchar(254) NOT NULL, ' +
        '"passwordHash" varchar(255) NOT NULL, ' +
        'role varchar(32) NOT NULL DEFAULT \'CUSTOMER\' CHECK (role IN (\'CUSTOMER\', \'ADMIN\')), ' +
        '"isActive" boolean NOT NULL DEFAULT true, ' +
        '"createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP, ' +
        '"updatedAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP' +
      ')',
    );

    await queryRunner.query(
      'CREATE UNIQUE INDEX idx_users_email ON users (email)',
    );

    await queryRunner.query(
      'CREATE TABLE auth_sessions (' +
        'id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ' +
        '"userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, ' +
        '"tokenHash" char(64) NOT NULL, ' +
        '"expiresAt" timestamptz NOT NULL, ' +
        '"createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP' +
      ')',
    );

    await queryRunner.query(
      'CREATE UNIQUE INDEX idx_auth_sessions_token_hash ON auth_sessions ("tokenHash")',
    );
    await queryRunner.query(
      'CREATE INDEX idx_auth_sessions_expires_at ON auth_sessions ("expiresAt")',
    );
    await queryRunner.query(
      'CREATE INDEX idx_auth_sessions_user_id ON auth_sessions ("userId")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE auth_sessions');
    await queryRunner.query('DROP TABLE users');
  }
}
