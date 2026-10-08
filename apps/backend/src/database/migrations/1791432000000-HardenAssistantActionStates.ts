import type { MigrationInterface, QueryRunner } from 'typeorm';

export class HardenAssistantActionStates1791432000000 implements MigrationInterface {
  name = 'HardenAssistantActionStates1791432000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE assistant_pending_actions DROP CONSTRAINT IF EXISTS assistant_pending_actions_status_check');
    await queryRunner.query(`ALTER TABLE assistant_pending_actions ADD CONSTRAINT assistant_pending_actions_status_check
      CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'REJECTED', 'FAILED'))`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`UPDATE assistant_pending_actions SET status = 'REJECTED'
      WHERE status IN ('PROCESSING', 'FAILED')`);
    await queryRunner.query('ALTER TABLE assistant_pending_actions DROP CONSTRAINT IF EXISTS assistant_pending_actions_status_check');
    await queryRunner.query(`ALTER TABLE assistant_pending_actions ADD CONSTRAINT assistant_pending_actions_status_check
      CHECK (status IN ('PENDING', 'COMPLETED', 'REJECTED'))`);
  }
}
