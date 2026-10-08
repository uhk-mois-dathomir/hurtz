import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Remove data owned exclusively by the deleted embedded chat UI.
 * Audit logs and all rental/MCP data remain untouched.
 */
export class RemoveEmbeddedAssistant1791467200000 implements MigrationInterface {
  name = 'RemoveEmbeddedAssistant1791467200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS assistant_pending_actions');
    await queryRunner.query('DROP TABLE IF EXISTS assistant_messages');
    await queryRunner.query('DROP TABLE IF EXISTS assistant_conversations');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE assistant_conversations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await queryRunner.query('CREATE INDEX idx_assistant_conversations_user_updated ON assistant_conversations ("userId", "updatedAt" DESC)');
    await queryRunner.query(`
      CREATE TABLE assistant_messages (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "conversationId" uuid NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE,
        role varchar(16) NOT NULL CHECK (role IN ('USER', 'ASSISTANT')),
        content text NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await queryRunner.query('CREATE INDEX idx_assistant_messages_conversation_created ON assistant_messages ("conversationId", "createdAt" DESC)');
    await queryRunner.query(`
      CREATE TABLE assistant_pending_actions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        "conversationId" uuid REFERENCES assistant_conversations(id) ON DELETE CASCADE,
        "actionType" varchar(32) NOT NULL CHECK ("actionType" IN ('create_reservation', 'cancel_reservation')),
        arguments jsonb NOT NULL,
        status varchar(16) NOT NULL DEFAULT 'PENDING'
          CHECK (status IN ('PENDING', 'PROCESSING', 'COMPLETED', 'REJECTED', 'FAILED')),
        "expiresAt" timestamptz NOT NULL,
        "resultText" text,
        "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await queryRunner.query('CREATE INDEX idx_assistant_pending_owner ON assistant_pending_actions ("userId", status, "expiresAt")');
  }
}
