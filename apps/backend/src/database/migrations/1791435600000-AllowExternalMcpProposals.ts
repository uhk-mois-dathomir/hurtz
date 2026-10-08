import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AllowExternalMcpProposals1791435600000 implements MigrationInterface {
  name = 'AllowExternalMcpProposals1791435600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE assistant_pending_actions ALTER COLUMN "conversationId" DROP NOT NULL');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DELETE FROM assistant_pending_actions WHERE "conversationId" IS NULL');
    await queryRunner.query('ALTER TABLE assistant_pending_actions ALTER COLUMN "conversationId" SET NOT NULL');
  }
}
