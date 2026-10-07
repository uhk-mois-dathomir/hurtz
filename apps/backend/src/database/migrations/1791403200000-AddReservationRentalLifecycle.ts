import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddReservationRentalLifecycle1791403200000
  implements MigrationInterface
{
  name = 'AddReservationRentalLifecycle1791403200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE reservations ' +
        'ADD COLUMN "pickupAt" timestamptz, ' +
        'ADD COLUMN "pickupOdometerKm" integer, ' +
        'ADD COLUMN "returnAt" timestamptz, ' +
        'ADD COLUMN "returnOdometerKm" integer',
    );

    await queryRunner.query(
      'ALTER TABLE reservations ' +
        'ADD CONSTRAINT chk_reservations_pickup_pair CHECK (("pickupAt" IS NULL) = ("pickupOdometerKm" IS NULL)), ' +
        'ADD CONSTRAINT chk_reservations_return_pair CHECK (("returnAt" IS NULL) = ("returnOdometerKm" IS NULL)), ' +
        'ADD CONSTRAINT chk_reservations_pickup_odometer CHECK ("pickupOdometerKm" IS NULL OR "pickupOdometerKm" >= 0), ' +
        'ADD CONSTRAINT chk_reservations_return_odometer CHECK ("returnOdometerKm" IS NULL OR "returnOdometerKm" >= 0), ' +
        'ADD CONSTRAINT chk_reservations_return_requires_pickup CHECK ("returnAt" IS NULL OR "pickupAt" IS NOT NULL), ' +
        'ADD CONSTRAINT chk_reservations_return_after_pickup CHECK ("returnAt" IS NULL OR "returnAt" >= "pickupAt"), ' +
        'ADD CONSTRAINT chk_reservations_odometer_progress CHECK (' +
          '"returnOdometerKm" IS NULL OR "pickupOdometerKm" IS NULL OR "returnOdometerKm" >= "pickupOdometerKm"' +
        ')',
    );

    await queryRunner.query(
      'CREATE UNIQUE INDEX idx_reservations_open_rental ' +
        'ON reservations ("vehicleId") ' +
        'WHERE "pickupAt" IS NOT NULL AND "returnAt" IS NULL',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DROP INDEX IF EXISTS idx_reservations_open_rental',
    );
    await queryRunner.query(
      'ALTER TABLE reservations ' +
        'DROP CONSTRAINT IF EXISTS chk_reservations_odometer_progress, ' +
        'DROP CONSTRAINT IF EXISTS chk_reservations_return_after_pickup, ' +
        'DROP CONSTRAINT IF EXISTS chk_reservations_return_requires_pickup, ' +
        'DROP CONSTRAINT IF EXISTS chk_reservations_return_odometer, ' +
        'DROP CONSTRAINT IF EXISTS chk_reservations_pickup_odometer, ' +
        'DROP CONSTRAINT IF EXISTS chk_reservations_return_pair, ' +
        'DROP CONSTRAINT IF EXISTS chk_reservations_pickup_pair',
    );
    await queryRunner.query(
      'ALTER TABLE reservations ' +
        'DROP COLUMN IF EXISTS "returnOdometerKm", ' +
        'DROP COLUMN IF EXISTS "returnAt", ' +
        'DROP COLUMN IF EXISTS "pickupOdometerKm", ' +
        'DROP COLUMN IF EXISTS "pickupAt"',
    );
  }
}
