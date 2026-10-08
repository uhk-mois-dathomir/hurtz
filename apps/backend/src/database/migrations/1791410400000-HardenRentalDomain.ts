import type { MigrationInterface, QueryRunner } from 'typeorm';

export class HardenRentalDomain1791410400000 implements MigrationInterface {
  name = 'HardenRentalDomain1791410400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE vehicles ADD COLUMN "registrationPlate" varchar(20)',
    );
    await queryRunner.query(
      `UPDATE vehicles SET "registrationPlate" = 'LEGACY-' || substring(replace(id::text, '-', '') from 1 for 8) WHERE "registrationPlate" IS NULL`,
    );
    await queryRunner.query(
      'ALTER TABLE vehicles ALTER COLUMN "registrationPlate" SET NOT NULL',
    );
    await queryRunner.query(
      'CREATE UNIQUE INDEX idx_vehicles_registration_plate ON vehicles ("registrationPlate")',
    );

    await queryRunner.query(
      'ALTER TABLE reservations ADD COLUMN "customerUserId" uuid',
    );
    await queryRunner.query(
      'UPDATE reservations r SET "customerUserId" = u.id FROM users u WHERE lower(r."customerEmail") = lower(u.email)',
    );
    await queryRunner.query(
      'ALTER TABLE reservations ADD CONSTRAINT fk_reservations_customer_user FOREIGN KEY ("customerUserId") REFERENCES users(id) ON DELETE SET NULL',
    );
    await queryRunner.query(
      'CREATE INDEX idx_reservations_customer_user_start_at ON reservations ("customerUserId", "startAt" DESC)',
    );

    await queryRunner.query(
      'ALTER TABLE reservations DROP CONSTRAINT IF EXISTS reservations_status_check',
    );
    await queryRunner.query(
      "ALTER TABLE reservations ADD CONSTRAINT reservations_status_check CHECK (status IN ('CONFIRMED', 'CANCELLED', 'COMPLETED', 'NO_SHOW'))",
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE reservations DROP CONSTRAINT IF EXISTS reservations_status_check',
    );
    await queryRunner.query(
      "ALTER TABLE reservations ADD CONSTRAINT reservations_status_check CHECK (status IN ('CONFIRMED', 'CANCELLED', 'COMPLETED'))",
    );
    await queryRunner.query(
      'DROP INDEX IF EXISTS idx_reservations_customer_user_start_at',
    );
    await queryRunner.query(
      'ALTER TABLE reservations DROP CONSTRAINT IF EXISTS fk_reservations_customer_user',
    );
    await queryRunner.query(
      'ALTER TABLE reservations DROP COLUMN IF EXISTS "customerUserId"',
    );
    await queryRunner.query(
      'DROP INDEX IF EXISTS idx_vehicles_registration_plate',
    );
    await queryRunner.query(
      'ALTER TABLE vehicles DROP COLUMN IF EXISTS "registrationPlate"',
    );
  }
}
