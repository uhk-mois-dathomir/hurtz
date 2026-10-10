import type { MigrationInterface, QueryRunner } from 'typeorm';
export class AddAutomaticReturnCharges1791658000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE reservation_charges DROP CONSTRAINT chk_charge_kind,
        ADD CONSTRAINT chk_charge_kind CHECK (kind IN ('MILEAGE','LATE_RETURN','FUEL','DAMAGE','ACCESSORY','OTHER')),
        ADD COLUMN source varchar(20),
        ADD CONSTRAINT chk_charge_source CHECK (source IN ('RETURN_MILEAGE','RETURN_LATE'));
      CREATE UNIQUE INDEX idx_charge_automatic_source ON reservation_charges ("reservationId", source) WHERE source IS NOT NULL;
      CREATE FUNCTION protect_charge_source() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF NEW.source IS DISTINCT FROM OLD.source THEN
          RAISE EXCEPTION 'Charge source is immutable' USING ERRCODE = '23514', CONSTRAINT = 'charge_immutable';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER protect_charge_source BEFORE UPDATE ON reservation_charges FOR EACH ROW EXECUTE FUNCTION protect_charge_source();
    `);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN IF EXISTS (SELECT 1 FROM reservation_charges WHERE kind = 'MILEAGE' OR source IS NOT NULL) THEN
        RAISE EXCEPTION 'Cannot revert while automatic charge history exists'; END IF; END $$;
      DROP TRIGGER protect_charge_source ON reservation_charges; DROP FUNCTION protect_charge_source();
      ALTER TABLE reservation_charges DROP COLUMN source, DROP CONSTRAINT chk_charge_kind,
        ADD CONSTRAINT chk_charge_kind CHECK (kind IN ('LATE_RETURN','FUEL','DAMAGE','ACCESSORY','OTHER'));
    `);
  }
}
