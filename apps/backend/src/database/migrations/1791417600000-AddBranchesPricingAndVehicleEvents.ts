import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBranchesPricingAndVehicleEvents1791417600000
  implements MigrationInterface
{
  name = 'AddBranchesPricingAndVehicleEvents1791417600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'CREATE TABLE branches (' +
        'name varchar(120) PRIMARY KEY, ' +
        'address varchar(240), ' +
        'latitude numeric(9,6), ' +
        'longitude numeric(9,6), ' +
        '"isActive" boolean NOT NULL DEFAULT true, ' +
        '"createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP, ' +
        '"updatedAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP' +
      ')',
    );
    await queryRunner.query(
      'CREATE INDEX idx_branches_active_name ON branches ("isActive", name)',
    );
    await queryRunner.query(
      'INSERT INTO branches (name) SELECT DISTINCT "branchName" FROM vehicles',
    );
    await queryRunner.query(
      'ALTER TABLE vehicles ADD CONSTRAINT fk_vehicles_branch_name ' +
        'FOREIGN KEY ("branchName") REFERENCES branches(name) ' +
        'ON UPDATE CASCADE ON DELETE RESTRICT',
    );

    await queryRunner.query(
      "ALTER TABLE vehicles ADD COLUMN currency char(3) NOT NULL DEFAULT 'CZK'",
    );
    await queryRunner.query(
      "ALTER TABLE vehicles ADD CONSTRAINT chk_vehicles_currency CHECK (currency ~ '^[A-Z]{3}$')",
    );

    await queryRunner.query(
      'ALTER TABLE reservations ' +
        'ADD COLUMN "dailyRateSnapshot" numeric(10,2), ' +
        'ADD COLUMN "rentalDays" integer, ' +
        "ADD COLUMN currency char(3) DEFAULT 'CZK'",
    );
    await queryRunner.query(
      'UPDATE reservations SET ' +
        '"rentalDays" = GREATEST(1, CEIL(EXTRACT(EPOCH FROM ("endAt" - "startAt")) / 86400.0)::integer), ' +
        '"dailyRateSnapshot" = ROUND("totalPrice" / GREATEST(1, CEIL(EXTRACT(EPOCH FROM ("endAt" - "startAt")) / 86400.0)), 2), ' +
        "currency = 'CZK'",
    );
    await queryRunner.query(
      'ALTER TABLE reservations ' +
        'ALTER COLUMN "dailyRateSnapshot" SET NOT NULL, ' +
        'ALTER COLUMN "rentalDays" SET NOT NULL, ' +
        'ALTER COLUMN currency SET NOT NULL',
    );
    await queryRunner.query(
      'ALTER TABLE reservations ' +
        'ADD CONSTRAINT chk_reservations_daily_rate_snapshot CHECK ("dailyRateSnapshot" >= 0), ' +
        'ADD CONSTRAINT chk_reservations_rental_days CHECK ("rentalDays" > 0), ' +
        "ADD CONSTRAINT chk_reservations_currency CHECK (currency ~ '^[A-Z]{3}$')",
    );

    await queryRunner.query(
      'CREATE TABLE vehicle_events (' +
        'id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ' +
        '"vehicleId" uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE, ' +
        '"eventType" varchar(32) NOT NULL CHECK ("eventType" IN (' +
          "'VEHICLE_CREATED', 'FLEET_UPDATED', 'RENTAL_PICKUP', 'RENTAL_RETURN'" +
        ')), ' +
        'status varchar(32), ' +
        '"odometerKm" integer, ' +
        '"branchName" varchar(120), ' +
        'latitude numeric(9,6), ' +
        'longitude numeric(9,6), ' +
        'metadata jsonb, ' +
        '"createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP' +
      ')',
    );
    await queryRunner.query(
      'CREATE INDEX idx_vehicle_events_vehicle_created ON vehicle_events ("vehicleId", "createdAt" DESC)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE vehicle_events');

    await queryRunner.query(
      'ALTER TABLE reservations ' +
        'DROP CONSTRAINT IF EXISTS chk_reservations_currency, ' +
        'DROP CONSTRAINT IF EXISTS chk_reservations_rental_days, ' +
        'DROP CONSTRAINT IF EXISTS chk_reservations_daily_rate_snapshot',
    );
    await queryRunner.query(
      'ALTER TABLE reservations ' +
        'DROP COLUMN IF EXISTS currency, ' +
        'DROP COLUMN IF EXISTS "rentalDays", ' +
        'DROP COLUMN IF EXISTS "dailyRateSnapshot"',
    );

    await queryRunner.query(
      'ALTER TABLE vehicles DROP CONSTRAINT IF EXISTS chk_vehicles_currency',
    );
    await queryRunner.query(
      'ALTER TABLE vehicles DROP COLUMN IF EXISTS currency',
    );
    await queryRunner.query(
      'ALTER TABLE vehicles DROP CONSTRAINT IF EXISTS fk_vehicles_branch_name',
    );
    await queryRunner.query('DROP TABLE branches');
  }
}
