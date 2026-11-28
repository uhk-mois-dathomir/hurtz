import type { MigrationInterface, QueryRunner } from 'typeorm';
export class NormalizeRefundVoidTimestampDefault1795900003000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query('ALTER TABLE payment_voids ALTER COLUMN "createdAt" SET DEFAULT now()');
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      'ALTER TABLE payment_voids ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP',
    );
  }
}
