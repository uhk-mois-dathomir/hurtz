import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAssistantPendingActions1791428400000 implements MigrationInterface {
  name = 'AddAssistantPendingActions1791428400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE assistant_pending_actions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        "conversationId" uuid NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE,
        "actionType" varchar(32) NOT NULL CHECK ("actionType" IN ('create_reservation', 'cancel_reservation')),
        arguments jsonb NOT NULL,
        status varchar(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'COMPLETED', 'REJECTED')),
        "expiresAt" timestamptz NOT NULL,
        "resultText" text,
        "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await queryRunner.query('CREATE INDEX idx_assistant_pending_owner ON assistant_pending_actions ("userId", status, "expiresAt")');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE assistant_pending_actions');
  }
}
