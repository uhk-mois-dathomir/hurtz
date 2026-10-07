import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAssistantAndAudit1791414000000 implements MigrationInterface {
  name = 'AddAssistantAndAudit1791414000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'CREATE TABLE audit_logs (' +
        'id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ' +
        '"actorUserId" uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT, ' +
        'source varchar(32) NOT NULL CHECK (source IN (\'MCP\', \'REST\')), ' +
        'action varchar(80) NOT NULL, ' +
        '"entityType" varchar(80) NOT NULL, ' +
        '"entityId" varchar(120), ' +
        'metadata jsonb, ' +
        '"createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP' +
      ')',
    );
    await queryRunner.query(
      'CREATE INDEX idx_audit_logs_actor_created_at ON audit_logs ("actorUserId", "createdAt" DESC)',
    );
    await queryRunner.query(
      'CREATE INDEX idx_audit_logs_entity ON audit_logs ("entityType", "entityId")',
    );

    await queryRunner.query(
      'CREATE TABLE assistant_conversations (' +
        'id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ' +
        '"userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, ' +
        '"createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP, ' +
        '"updatedAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP' +
      ')',
    );
    await queryRunner.query(
      'CREATE INDEX idx_assistant_conversations_user_updated ON assistant_conversations ("userId", "updatedAt" DESC)',
    );

    await queryRunner.query(
      'CREATE TABLE assistant_messages (' +
        'id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ' +
        '"conversationId" uuid NOT NULL REFERENCES assistant_conversations(id) ON DELETE CASCADE, ' +
        'role varchar(16) NOT NULL CHECK (role IN (\'USER\', \'ASSISTANT\')), ' +
        'content text NOT NULL, ' +
        '"createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP' +
      ')',
    );
    await queryRunner.query(
      'CREATE INDEX idx_assistant_messages_conversation_created ON assistant_messages ("conversationId", "createdAt" DESC)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE assistant_messages');
    await queryRunner.query('DROP TABLE assistant_conversations');
    await queryRunner.query('DROP TABLE audit_logs');
  }
}
