import type { MigrationInterface, QueryRunner } from 'typeorm';

export class IndexReservationIdempotencyRetention1791463600000 implements MigrationInterface {
  name = 'IndexReservationIdempotencyRetention1791463600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'CREATE INDEX idx_reservation_idempotency_created_at ON reservation_idempotency ("createdAt")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX idx_reservation_idempotency_created_at');
  }
}
