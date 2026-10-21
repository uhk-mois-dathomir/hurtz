import type { MigrationInterface, QueryRunner } from 'typeorm';

export class RemoveLegacyRentalFees1791680401000 implements MigrationInterface {
  name = 'RemoveLegacyRentalFees1791680401000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
-- The earlier migrations remain untouched. This intentionally discards the legacy financial detail.
CREATE OR REPLACE FUNCTION public.guard_customer_profile() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = NEW."userId" AND role = 'CUSTOMER') THEN
    RAISE EXCEPTION 'Profile owner must be a customer' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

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

CREATE OR REPLACE FUNCTION public.protect_reservation_terms() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW."dailyRateSnapshot", NEW.currency, NEW."vehicleSnapshot",
    NEW."pickupBranchId", NEW."returnBranchId",
    NEW."pickupBranchNameSnapshot", NEW."returnBranchNameSnapshot") IS DISTINCT FROM
    ROW(OLD."dailyRateSnapshot", OLD.currency, OLD."vehicleSnapshot",
    OLD."pickupBranchId", OLD."returnBranchId",
    OLD."pickupBranchNameSnapshot", OLD."returnBranchNameSnapshot") THEN
    RAISE EXCEPTION 'Agreed reservation rates and branches are immutable'
      USING ERRCODE = '23514', CONSTRAINT = 'reservation_terms_immutable';
  END IF;
  IF ROW(NEW."rentalDays", NEW."totalPrice") IS DISTINCT FROM ROW(OLD."rentalDays", OLD."totalPrice")
    AND (OLD.status <> 'CONFIRMED' OR NEW.status <> 'CONFIRMED'
      OR NEW."totalPrice" <> round(OLD."dailyRateSnapshot" * NEW."rentalDays", 2)) THEN
    RAISE EXCEPTION 'Reservation price must equal the agreed daily rate times rental days'
      USING ERRCODE = '23514', CONSTRAINT = 'reservation_terms_immutable';
  END IF;
  RETURN NEW;
END $$;

-- Preserve rental payments and refunds, but discontinue deposits, allocations and extra charges.
CREATE OR REPLACE FUNCTION public.guard_payment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE booking_currency char(3); booking_total numeric; booking_status varchar;
  original record; refunded numeric; collected numeric;
BEGIN
  SELECT currency, "totalPrice", status INTO booking_currency, booking_total, booking_status
    FROM public.reservations WHERE id = NEW."reservationId" FOR UPDATE;
  IF NEW.currency IS DISTINCT FROM booking_currency THEN
    RAISE EXCEPTION 'Currency differs from reservation'
      USING ERRCODE = '23514', CONSTRAINT = 'payment_currency';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status <> 'PENDING' AND NEW IS DISTINCT FROM OLD THEN
      RAISE EXCEPTION 'Processed payments are immutable'
        USING ERRCODE = '23514', CONSTRAINT = 'payment_immutable';
    END IF;
    IF NEW.kind <> OLD.kind OR NEW."reservationId" <> OLD."reservationId" OR NEW.amount <> OLD.amount
      OR NEW.currency <> OLD.currency OR NEW.method <> OLD.method
      OR NEW."originalPaymentId" IS DISTINCT FROM OLD."originalPaymentId" THEN
      RAISE EXCEPTION 'Payment terms are immutable'
        USING ERRCODE = '23514', CONSTRAINT = 'payment_immutable';
    END IF;
  END IF;
  IF NEW.kind = 'DEPOSIT' AND (TG_OP = 'INSERT' OR NEW.status = 'PAID') THEN
    RAISE EXCEPTION 'Security deposits are no longer accepted'
      USING ERRCODE = '23514', CONSTRAINT = 'payment_deposit_disabled';
  END IF;
  IF NEW.kind = 'REFUND' THEN
    SELECT id, kind, status, "reservationId", currency, amount INTO original
      FROM public.payments WHERE id = NEW."originalPaymentId" FOR UPDATE;
    IF original.id IS NULL OR original.kind = 'REFUND' OR original.status <> 'PAID'
      OR original."reservationId" <> NEW."reservationId" OR original.currency <> NEW.currency THEN
      RAISE EXCEPTION 'Invalid refund source'
        USING ERRCODE = '23514', CONSTRAINT = 'payment_refund_limit';
    END IF;
    IF NEW.status = 'PAID' THEN
      SELECT COALESCE(sum(amount), 0) INTO refunded FROM public.payments
        WHERE "originalPaymentId" = original.id AND status = 'PAID' AND id <> NEW.id;
      IF refunded + NEW.amount > original.amount THEN
        RAISE EXCEPTION 'Refund exceeds paid amount'
          USING ERRCODE = '23514', CONSTRAINT = 'payment_refund_limit';
      END IF;
    END IF;
  ELSE
    IF NEW.status = 'PAID' AND booking_status IN ('CANCELLED', 'NO_SHOW') THEN
      RAISE EXCEPTION 'Reservation is closed'
        USING ERRCODE = '23514', CONSTRAINT = 'payment_rental_limit';
    END IF;
    IF NEW.kind = 'RENTAL' AND NEW.status = 'PAID' THEN
      SELECT COALESCE(sum(p.amount), 0) INTO collected FROM public.payments p
        WHERE p."reservationId" = NEW."reservationId" AND p.kind = 'RENTAL'
          AND p.status = 'PAID' AND p.id <> NEW.id;
      SELECT collected - COALESCE(sum(refund.amount), 0) INTO collected FROM public.payments refund
        JOIN public.payments parent ON parent.id = refund."originalPaymentId"
        WHERE parent."reservationId" = NEW."reservationId" AND parent.kind = 'RENTAL'
          AND refund.status = 'PAID';
      IF collected + NEW.amount > booking_total THEN
        RAISE EXCEPTION 'Rental payments exceed reservation price'
          USING ERRCODE = '23514', CONSTRAINT = 'payment_rental_limit';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS protect_agreed_deposit ON public.reservations;
DROP FUNCTION IF EXISTS public.protect_agreed_deposit();

DROP TABLE IF EXISTS public.deposit_applications;
DROP TABLE IF EXISTS public.reservation_charges;
DROP TABLE IF EXISTS public.reservation_amendments;
DROP FUNCTION IF EXISTS public.guard_deposit_application();
DROP FUNCTION IF EXISTS public.guard_reservation_charge();
DROP FUNCTION IF EXISTS public.protect_charge_source();
DROP FUNCTION IF EXISTS public.guard_reservation_amendment();

ALTER TABLE public.vehicles
  DROP COLUMN "depositAmount",
  DROP COLUMN "includedKmPerDay",
  DROP COLUMN "extraKmRate",
  DROP COLUMN "lateReturnHourlyRate";
ALTER TABLE public.customer_profiles
  DROP COLUMN "driverLicenseVerifiedAt",
  DROP COLUMN "driverLicenseVerifiedBy";
ALTER TABLE public.reservations
  DROP COLUMN "depositAmountSnapshot",
  DROP COLUMN "includedKmSnapshot",
  DROP COLUMN "extraKmRateSnapshot",
  DROP COLUMN "lateReturnHourlyRateSnapshot";
`);
  }

  down(): Promise<void> {
    return Promise.reject(
      new Error(
        'This migration drops financial and verification history and cannot be reversed safely. Restore a database backup instead.',
      ),
    );
  }
}
