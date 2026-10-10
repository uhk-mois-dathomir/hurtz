import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAgreedTermsAndDriverHistory1791654400000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE vehicles
        ADD COLUMN "includedKmPerDay" integer,
        ADD COLUMN "extraKmRate" numeric(10,2) NOT NULL DEFAULT 0,
        ADD COLUMN "lateReturnHourlyRate" numeric(10,2) NOT NULL DEFAULT 0,
        ADD CONSTRAINT chk_vehicle_rental_rules CHECK (
          "includedKmPerDay" BETWEEN 0 AND 1000000 AND "extraKmRate" BETWEEN 0 AND 99999999.99 AND "lateReturnHourlyRate" BETWEEN 0 AND 99999999.99);
      -- Existing bookings retain unlimited mileage and no automatic penalties.
      ALTER TABLE reservations
        ADD COLUMN "includedKmSnapshot" integer,
        ADD COLUMN "extraKmRateSnapshot" numeric(10,2) NOT NULL DEFAULT 0,
        ADD COLUMN "lateReturnHourlyRateSnapshot" numeric(10,2) NOT NULL DEFAULT 0,
        ADD COLUMN "driverVerificationSnapshot" jsonb,
        ADD CONSTRAINT chk_reservation_rental_rules CHECK (
          "includedKmSnapshot" >= 0 AND "extraKmRateSnapshot" BETWEEN 0 AND 99999999.99 AND "lateReturnHourlyRateSnapshot" BETWEEN 0 AND 99999999.99);
      CREATE FUNCTION protect_reservation_terms() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF ROW(NEW."dailyRateSnapshot", NEW."rentalDays",
            NEW.currency, NEW."totalPrice", NEW."vehicleSnapshot", NEW."pickupBranchId", NEW."returnBranchId",
            NEW."pickupBranchNameSnapshot", NEW."returnBranchNameSnapshot", NEW."includedKmSnapshot",
            NEW."extraKmRateSnapshot", NEW."lateReturnHourlyRateSnapshot") IS DISTINCT FROM
          ROW(OLD."dailyRateSnapshot", OLD."rentalDays",
            OLD.currency, OLD."totalPrice", OLD."vehicleSnapshot", OLD."pickupBranchId", OLD."returnBranchId",
            OLD."pickupBranchNameSnapshot", OLD."returnBranchNameSnapshot", OLD."includedKmSnapshot",
            OLD."extraKmRateSnapshot", OLD."lateReturnHourlyRateSnapshot") THEN
          RAISE EXCEPTION 'Agreed reservation terms are immutable; use charges for adjustments'
            USING ERRCODE = '23514', CONSTRAINT = 'reservation_terms_immutable';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER protect_reservation_terms BEFORE UPDATE ON reservations
        FOR EACH ROW EXECUTE FUNCTION protect_reservation_terms();
      CREATE FUNCTION capture_driver_verification() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE profile record;
      BEGIN
        IF TG_OP = 'INSERT' THEN
          IF NEW."pickupAt" IS NULL THEN
            IF NEW."driverVerificationSnapshot" IS NOT NULL THEN
              RAISE EXCEPTION 'Driver verification is captured only at pickup'
                USING ERRCODE = '23514', CONSTRAINT = 'driver_snapshot_immutable';
            END IF;
            RETURN NEW;
          END IF;
        ELSIF OLD."pickupAt" IS NOT NULL OR NEW."pickupAt" IS NULL THEN
          IF NEW."driverVerificationSnapshot" IS DISTINCT FROM OLD."driverVerificationSnapshot" THEN
            RAISE EXCEPTION 'Historical driver verification is immutable'
              USING ERRCODE = '23514', CONSTRAINT = 'driver_snapshot_immutable';
          END IF;
          RETURN NEW;
        END IF;
        SELECT "driverLicenseNumber", "driverLicenseVerifiedAt", "driverLicenseVerifiedBy", "driverLicenseValidUntil", "driverLicenseCategories" INTO profile FROM customer_profiles WHERE "userId" = NEW."customerUserId" FOR UPDATE;
        IF NOT FOUND OR profile."driverLicenseNumber" IS NULL OR profile."driverLicenseVerifiedAt" IS NULL
          OR profile."driverLicenseVerifiedBy" IS NULL OR profile."driverLicenseValidUntil" IS NULL
          OR NOT ('B' = ANY(profile."driverLicenseCategories")) THEN
          RAISE EXCEPTION 'Pickup requires verified driver details'
            USING ERRCODE = '23514', CONSTRAINT = 'driver_snapshot_required';
        END IF;
        NEW."driverVerificationSnapshot" := jsonb_build_object(
          'customerUserId', NEW."customerUserId", 'driverLicenseNumber', profile."driverLicenseNumber",
          'driverLicenseValidUntil', profile."driverLicenseValidUntil", 'driverLicenseCategories', profile."driverLicenseCategories",
          'verifiedAt', profile."driverLicenseVerifiedAt", 'verifiedBy', profile."driverLicenseVerifiedBy", 'capturedAt', NEW."pickupAt");
        RETURN NEW;
      END $$;
      CREATE TRIGGER capture_driver_verification BEFORE INSERT OR UPDATE ON reservations
        FOR EACH ROW EXECUTE FUNCTION capture_driver_verification();
    `);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TRIGGER capture_driver_verification ON reservations; DROP FUNCTION capture_driver_verification();
      DROP TRIGGER protect_reservation_terms ON reservations; DROP FUNCTION protect_reservation_terms();
      ALTER TABLE reservations DROP CONSTRAINT chk_reservation_rental_rules,
        DROP COLUMN "includedKmSnapshot", DROP COLUMN "extraKmRateSnapshot",
        DROP COLUMN "lateReturnHourlyRateSnapshot", DROP COLUMN "driverVerificationSnapshot";
      ALTER TABLE vehicles DROP CONSTRAINT chk_vehicle_rental_rules,
        DROP COLUMN "includedKmPerDay", DROP COLUMN "extraKmRate", DROP COLUMN "lateReturnHourlyRate";
    `);
  }
}
