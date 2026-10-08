import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Existing fleet records stay readable without inventing VINs.
 * All new inserts require VIN, and populated VINs cannot be cleared.
 */
export class AddVehicleVin1791442800000 implements MigrationInterface {
  name = 'AddVehicleVin1791442800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE vehicles ADD COLUMN vin varchar(17)');
    await queryRunner.query(`
      ALTER TABLE vehicles
      ADD CONSTRAINT chk_vehicles_vin_format
      CHECK (vin IS NULL OR vin ~ '^[A-HJ-NPR-Z0-9]{17}$')
    `);
    await queryRunner.query(
      'CREATE UNIQUE INDEX idx_vehicles_vin ON vehicles (vin) WHERE vin IS NOT NULL',
    );
    await queryRunner.query(`
      CREATE FUNCTION guard_vehicle_vin()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF (TG_OP = 'INSERT' AND NEW.vin IS NULL)
          OR (TG_OP = 'UPDATE' AND OLD.vin IS NOT NULL AND NEW.vin IS NULL)
        THEN
          RAISE EXCEPTION 'VIN is required for new vehicles and cannot be removed'
            USING ERRCODE = '23514', CONSTRAINT = 'vehicles_vin_required';
        END IF;
        RETURN NEW;
      END $$;
    `);
    await queryRunner.query(`
      CREATE TRIGGER guard_vehicle_vin
      BEFORE INSERT OR UPDATE ON vehicles
      FOR EACH ROW EXECUTE FUNCTION guard_vehicle_vin()
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS guard_vehicle_vin ON vehicles');
    await queryRunner.query('DROP FUNCTION IF EXISTS guard_vehicle_vin()');
    await queryRunner.query('DROP INDEX IF EXISTS idx_vehicles_vin');
    await queryRunner.query('ALTER TABLE vehicles DROP CONSTRAINT IF EXISTS chk_vehicles_vin_format');
    await queryRunner.query('ALTER TABLE vehicles DROP COLUMN IF EXISTS vin');
  }
}
