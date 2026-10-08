import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVehicleMaintenanceBlocks1791424800000 implements MigrationInterface {
  name = 'AddVehicleMaintenanceBlocks1791424800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE vehicle_blocks (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "vehicleId" uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
        "startAt" timestamptz NOT NULL,
        "endAt" timestamptz NOT NULL,
        reason varchar(240) NOT NULL,
        "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT chk_vehicle_blocks_interval CHECK ("endAt" > "startAt"),
        CONSTRAINT chk_vehicle_blocks_reason CHECK (length(trim(reason)) > 0)
      )
    `);
    await queryRunner.query('CREATE INDEX idx_vehicle_blocks_vehicle_dates ON vehicle_blocks ("vehicleId", "startAt", "endAt")');
    await queryRunner.query(`
      ALTER TABLE vehicle_blocks ADD CONSTRAINT vehicle_blocks_no_overlap
      EXCLUDE USING gist (
        "vehicleId" WITH =,
        tstzrange("startAt", "endAt", '[)') WITH &&
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE vehicle_blocks');
  }
}
