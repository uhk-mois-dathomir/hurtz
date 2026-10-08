import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddReservationIdempotency1791460000000 implements MigrationInterface {
  name = 'AddReservationIdempotency1791460000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE reservation_idempotency (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        "key" varchar(128) NOT NULL,
        "requestHash" char(64) NOT NULL,
        "reservationId" uuid REFERENCES reservations(id) ON DELETE RESTRICT,
        "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await queryRunner.query(
      'CREATE UNIQUE INDEX idx_reservation_idempotency_owner_key ON reservation_idempotency ("userId", "key")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE reservation_idempotency');
  }
}
