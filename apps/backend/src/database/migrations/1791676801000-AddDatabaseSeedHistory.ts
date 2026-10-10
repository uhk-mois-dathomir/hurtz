import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDatabaseSeedHistory1791676801000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE database_seeds (
        name varchar(100) PRIMARY KEY,
        completed_at timestamptz NOT NULL DEFAULT now()
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE database_seeds');
  }
}
