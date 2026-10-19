import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ConfigureDriverVerificationTimeZone1792368000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
CREATE OR REPLACE FUNCTION public.capture_driver_verification() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE profile record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."pickupAt" IS NULL THEN
      IF NEW."driverVerificationSnapshot" IS NOT NULL THEN
        RAISE EXCEPTION 'Driver details are captured only at pickup'
          USING ERRCODE = '23514', CONSTRAINT = 'driver_snapshot_immutable';
      END IF;
      RETURN NEW;
    END IF;
  ELSIF OLD."pickupAt" IS NOT NULL OR NEW."pickupAt" IS NULL THEN
    IF NEW."driverVerificationSnapshot" IS DISTINCT FROM OLD."driverVerificationSnapshot" THEN
      RAISE EXCEPTION 'Historical driver details are immutable'
        USING ERRCODE = '23514', CONSTRAINT = 'driver_snapshot_immutable';
    END IF;
    RETURN NEW;
  END IF;

  SELECT "driverLicenseNumber", "driverLicenseValidUntil", "driverLicenseCategories" INTO profile
  FROM public.customer_profiles WHERE "userId" = NEW."customerUserId" FOR UPDATE;
  IF NOT FOUND OR profile."driverLicenseNumber" IS NULL
    OR profile."driverLicenseValidUntil" IS NULL
    OR profile."driverLicenseValidUntil" < (NEW."pickupAt" AT TIME ZONE COALESCE(NULLIF(current_setting('hurtz.business_time_zone', true), ''), 'Europe/Prague'))::date
    OR NOT ('B' = ANY(profile."driverLicenseCategories")) THEN
    RAISE EXCEPTION 'Pickup requires valid category B driver details'
      USING ERRCODE = '23514', CONSTRAINT = 'driver_snapshot_required';
  END IF;
  NEW."driverVerificationSnapshot" := jsonb_build_object(
    'customerUserId', NEW."customerUserId",
    'driverLicenseNumber', profile."driverLicenseNumber",
    'driverLicenseValidUntil', profile."driverLicenseValidUntil",
    'driverLicenseCategories', profile."driverLicenseCategories",
    'capturedAt', NEW."pickupAt"
  );
  RETURN NEW;
END $$;
`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
CREATE OR REPLACE FUNCTION public.capture_driver_verification() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE profile record;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW."pickupAt" IS NULL THEN
      IF NEW."driverVerificationSnapshot" IS NOT NULL THEN
        RAISE EXCEPTION 'Driver details are captured only at pickup'
          USING ERRCODE = '23514', CONSTRAINT = 'driver_snapshot_immutable';
      END IF;
      RETURN NEW;
    END IF;
  ELSIF OLD."pickupAt" IS NOT NULL OR NEW."pickupAt" IS NULL THEN
    IF NEW."driverVerificationSnapshot" IS DISTINCT FROM OLD."driverVerificationSnapshot" THEN
      RAISE EXCEPTION 'Historical driver details are immutable'
        USING ERRCODE = '23514', CONSTRAINT = 'driver_snapshot_immutable';
    END IF;
    RETURN NEW;
  END IF;

  SELECT "driverLicenseNumber", "driverLicenseValidUntil", "driverLicenseCategories" INTO profile
  FROM public.customer_profiles WHERE "userId" = NEW."customerUserId" FOR UPDATE;
  IF NOT FOUND OR profile."driverLicenseNumber" IS NULL
    OR profile."driverLicenseValidUntil" IS NULL
    OR profile."driverLicenseValidUntil" < (NEW."pickupAt" AT TIME ZONE 'Europe/Prague')::date
    OR NOT ('B' = ANY(profile."driverLicenseCategories")) THEN
    RAISE EXCEPTION 'Pickup requires valid category B driver details'
      USING ERRCODE = '23514', CONSTRAINT = 'driver_snapshot_required';
  END IF;
  NEW."driverVerificationSnapshot" := jsonb_build_object(
    'customerUserId', NEW."customerUserId",
    'driverLicenseNumber', profile."driverLicenseNumber",
    'driverLicenseValidUntil', profile."driverLicenseValidUntil",
    'driverLicenseCategories', profile."driverLicenseCategories",
    'capturedAt', NEW."pickupAt"
  );
  RETURN NEW;
END $$;
`);
  }
}
