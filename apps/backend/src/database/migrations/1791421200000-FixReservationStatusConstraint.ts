import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The original reservations status check was generated without a stable name.
 * Dropping only reservations_status_check left that old check in place,
 * so NO_SHOW could not be persisted. Normalize both constraints safely.
 */
export class FixReservationStatusConstraint1791421200000 implements MigrationInterface {
  name = 'FixReservationStatusConstraint1791421200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      DECLARE constraint_name text;
      BEGIN
        FOR constraint_name IN
          SELECT c.conname FROM pg_constraint c
          JOIN pg_class t ON t.oid = c.conrelid
          JOIN pg_namespace n ON n.oid = t.relnamespace
          WHERE n.nspname = current_schema()
            AND t.relname = 'reservations'
            AND c.contype = 'c'
            AND pg_get_constraintdef(c.oid) LIKE '%status%'
        LOOP
          EXECUTE format('ALTER TABLE reservations DROP CONSTRAINT %I', constraint_name);
        END LOOP;
      END $$;
    `);
    await queryRunner.query(`
      ALTER TABLE reservations ADD CONSTRAINT reservations_status_check
      CHECK (status IN ('CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW'))
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE reservations DROP CONSTRAINT IF EXISTS reservations_status_check');
    await queryRunner.query(`
      ALTER TABLE reservations ADD CONSTRAINT reservations_status_check
      CHECK (status IN ('CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW'))
    `);
  }
}
