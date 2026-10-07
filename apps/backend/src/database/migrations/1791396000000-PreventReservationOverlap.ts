import type { MigrationInterface, QueryRunner } from 'typeorm';

export class PreventReservationOverlap1791396000000 implements MigrationInterface {
  name = 'PreventReservationOverlap1791396000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS btree_gist');
    await queryRunner.query(`
      ALTER TABLE reservations
      ADD CONSTRAINT reservations_no_overlap
      EXCLUDE USING gist (
        "vehicleId" WITH =,
        tstzrange("startAt", "endAt", '[)') WITH &&
      )
      WHERE (status = 'CONFIRMED')
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE reservations DROP CONSTRAINT IF EXISTS reservations_no_overlap',
    );
  }
}
