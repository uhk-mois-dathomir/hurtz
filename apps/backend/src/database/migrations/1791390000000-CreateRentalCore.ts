import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRentalCore1791390000000 implements MigrationInterface {
  name = 'CreateRentalCore1791390000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE vehicles (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        make varchar(80) NOT NULL,
        model varchar(80) NOT NULL,
        category varchar(32) NOT NULL CHECK (category IN ('ECONOMY', 'COMPACT', 'SUV', 'VAN', 'PREMIUM')),
        transmission varchar(32) NOT NULL CHECK (transmission IN ('MANUAL', 'AUTOMATIC')),
        "fuelType" varchar(32) NOT NULL CHECK ("fuelType" IN ('PETROL', 'DIESEL', 'HYBRID', 'ELECTRIC')),
        seats smallint NOT NULL CHECK (seats > 0),
        "dailyRate" numeric(10,2) NOT NULL CHECK ("dailyRate" >= 0),
        status varchar(32) NOT NULL DEFAULT 'AVAILABLE' CHECK (status IN ('AVAILABLE', 'RENTED', 'MAINTENANCE', 'INACTIVE')),
        "isActive" boolean NOT NULL DEFAULT true,
        "odometerKm" integer NOT NULL DEFAULT 0 CHECK ("odometerKm" >= 0),
        "branchName" varchar(120) NOT NULL,
        latitude numeric(9,6),
        longitude numeric(9,6),
        "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await queryRunner.query(
      'CREATE INDEX idx_vehicles_active_status ON vehicles ("isActive", status)',
    );
    await queryRunner.query(
      'CREATE INDEX idx_vehicles_category_daily_rate ON vehicles (category, "dailyRate")',
    );
    await queryRunner.query('CREATE INDEX idx_vehicles_branch_name ON vehicles ("branchName")');

    await queryRunner.query(`
      CREATE TABLE reservations (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "vehicleId" uuid NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
        "customerName" varchar(120) NOT NULL,
        "customerEmail" varchar(254) NOT NULL,
        "startAt" timestamptz NOT NULL,
        "endAt" timestamptz NOT NULL,
        "totalPrice" numeric(10,2) NOT NULL CHECK ("totalPrice" >= 0),
        status varchar(32) NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN ('CONFIRMED', 'CANCELLED', 'COMPLETED')),
        "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT chk_reservation_interval CHECK ("endAt" > "startAt")
      )
    `);
    await queryRunner.query(
      'CREATE INDEX idx_reservations_vehicle_interval ON reservations ("vehicleId", "startAt", "endAt")',
    );
    await queryRunner.query(
      'CREATE INDEX idx_reservations_customer_email_start_at ON reservations ("customerEmail", "startAt" DESC)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE reservations');
    await queryRunner.query('DROP TABLE vehicles');
  }
}
