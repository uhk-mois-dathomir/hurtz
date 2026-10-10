import type { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1791676800000 implements MigrationInterface {
  name = 'InitialSchema1791676800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Functions reference tables and sequences created later in this transaction.
    await queryRunner.query('SET LOCAL check_function_bodies = false');
    await queryRunner.query(`
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;

COMMENT ON EXTENSION btree_gist IS 'support for indexing common datatypes in GiST';

CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA public;

COMMENT ON EXTENSION "uuid-ossp" IS 'generate universally unique identifiers (UUIDs)';

CREATE FUNCTION public.branch_open_at(branch_id uuid, at_time timestamp with time zone) RETURNS boolean
    LANGUAGE plpgsql
    AS $$
      DECLARE hours jsonb; zone varchar; local_time timestamp;
      BEGIN
        SELECT "openingHours", "timeZone" INTO hours, zone FROM branches WHERE id = branch_id FOR SHARE;
        IF NOT FOUND THEN RETURN false; END IF;
        IF hours IS NULL THEN RETURN true; END IF;
        local_time := at_time AT TIME ZONE zone;
        RETURN EXISTS (SELECT 1 FROM jsonb_array_elements(hours) period
          WHERE (period->>'dayOfWeek')::integer = extract(isodow FROM local_time)
            AND (period->>'opensAt')::time <= local_time::time
            AND local_time::time < (period->>'closesAt')::time);
      END $$;

CREATE FUNCTION public.capture_driver_verification() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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

CREATE FUNCTION public.default_reservation_branches() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      DECLARE vehicle_branch uuid;
      BEGIN
        SELECT "branchId" INTO vehicle_branch FROM vehicles WHERE id = NEW."vehicleId" FOR UPDATE;
        NEW."pickupBranchId" := COALESCE(NEW."pickupBranchId", (SELECT "returnBranchId" FROM reservations
          WHERE "vehicleId" = NEW."vehicleId" AND status = 'CONFIRMED' AND "endAt" <= NEW."startAt"
          ORDER BY "endAt" DESC LIMIT 1), vehicle_branch);
        NEW."returnBranchId" := COALESCE(NEW."returnBranchId", NEW."pickupBranchId");
        IF NEW."pickupBranchNameSnapshot" IS NULL THEN
          SELECT name INTO NEW."pickupBranchNameSnapshot" FROM branches WHERE id = NEW."pickupBranchId";
        END IF;
        IF NEW."returnBranchNameSnapshot" IS NULL THEN
          SELECT name INTO NEW."returnBranchNameSnapshot" FROM branches WHERE id = NEW."returnBranchId";
        END IF;
        RETURN NEW;
      END $$;

CREATE FUNCTION public.guard_customer_profile() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM users WHERE id = NEW."userId" AND role = 'CUSTOMER') THEN
          RAISE EXCEPTION 'Profile owner must be a customer' USING ERRCODE = '23514';
        END IF;
        IF TG_OP = 'UPDATE' THEN
          IF NEW."driverLicenseNumber" IS DISTINCT FROM OLD."driverLicenseNumber"
            OR NEW."driverLicenseValidUntil" IS DISTINCT FROM OLD."driverLicenseValidUntil"
            OR NEW."driverLicenseCategories" IS DISTINCT FROM OLD."driverLicenseCategories" THEN
            NEW."driverLicenseVerifiedAt" := NULL; NEW."driverLicenseVerifiedBy" := NULL;
          END IF;
        END IF;
        IF NEW."driverLicenseVerifiedBy" IS NOT NULL THEN
          IF TG_OP = 'INSERT' OR NEW."driverLicenseVerifiedBy" IS DISTINCT FROM OLD."driverLicenseVerifiedBy"
            OR NEW."driverLicenseVerifiedAt" IS DISTINCT FROM OLD."driverLicenseVerifiedAt" THEN
            IF NEW."driverLicenseValidUntil" IS NULL OR NEW."driverLicenseValidUntil" < CURRENT_DATE
              OR cardinality(NEW."driverLicenseCategories") = 0 THEN
              RAISE EXCEPTION 'License must be current and have categories' USING ERRCODE = '23514', CONSTRAINT = 'license_current';
            END IF;
            IF NOT EXISTS (SELECT 1 FROM users WHERE id = NEW."driverLicenseVerifiedBy" AND role = 'ADMIN' AND "isActive") THEN
              RAISE EXCEPTION 'Verifier must be an active administrator' USING ERRCODE = '23514';
            END IF;
          END IF;
        END IF;
        RETURN NEW;
      END $$;

CREATE FUNCTION public.guard_deposit_application() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      DECLARE booking record; original record; charge record; used numeric; applied numeric; paid numeric;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Void deposit applications instead of deleting them' USING ERRCODE = '23514', CONSTRAINT = 'deposit_application_immutable';
        END IF;
        SELECT currency, status, "totalPrice" INTO booking FROM reservations WHERE id = NEW."reservationId" FOR UPDATE;
        IF TG_OP = 'UPDATE' THEN
          IF (to_jsonb(NEW) - 'voidedAt' - 'voidedBy') IS DISTINCT FROM (to_jsonb(OLD) - 'voidedAt' - 'voidedBy')
            OR (OLD."voidedAt" IS NOT NULL AND NEW IS DISTINCT FROM OLD) THEN
            RAISE EXCEPTION 'Deposit application terms are immutable' USING ERRCODE = '23514', CONSTRAINT = 'deposit_application_immutable';
          END IF;
        END IF;
        IF TG_OP = 'INSERT' AND NEW."voidedAt" IS NOT NULL THEN
          RAISE EXCEPTION 'New applications cannot be voided' USING ERRCODE = '23514', CONSTRAINT = 'deposit_application_state';
        END IF;
        IF NEW."voidedAt" IS NOT NULL THEN RETURN NEW; END IF;
        SELECT "reservationId", currency, kind, status, amount INTO original FROM payments WHERE id = NEW."paymentId" FOR UPDATE;
        SELECT "reservationId", currency, amount, "voidedAt" INTO charge FROM reservation_charges WHERE id = NEW."chargeId" FOR UPDATE;
        IF booking.status IS DISTINCT FROM 'COMPLETED' OR original.kind IS DISTINCT FROM 'DEPOSIT' OR original.status IS DISTINCT FROM 'PAID'
          OR charge."reservationId" IS DISTINCT FROM NEW."reservationId" OR original."reservationId" IS DISTINCT FROM NEW."reservationId"
          OR NEW.currency IS DISTINCT FROM booking.currency OR NEW.currency IS DISTINCT FROM original.currency
          OR NEW.currency IS DISTINCT FROM charge.currency OR charge."voidedAt" IS NOT NULL THEN
          RAISE EXCEPTION 'Deposit application requires a returned rental, paid deposit and active matching charge'
            USING ERRCODE = '23514', CONSTRAINT = 'deposit_application_state';
        END IF;
        SELECT COALESCE(sum(amount), 0) INTO used FROM payments WHERE "originalPaymentId" = NEW."paymentId" AND status = 'PAID';
        SELECT used + COALESCE(sum(amount), 0) INTO used FROM deposit_applications
          WHERE "paymentId" = NEW."paymentId" AND "voidedAt" IS NULL AND id <> NEW.id;
        SELECT COALESCE(sum(amount), 0) INTO applied FROM deposit_applications WHERE "chargeId" = NEW."chargeId" AND "voidedAt" IS NULL AND id <> NEW.id;
        IF used + NEW.amount > original.amount OR applied + NEW.amount > charge.amount THEN
          RAISE EXCEPTION 'Application exceeds remaining deposit or charge' USING ERRCODE = '23514', CONSTRAINT = 'deposit_application_limit';
        END IF;
        SELECT COALESCE(sum(amount), 0) INTO paid FROM payments WHERE "reservationId" = NEW."reservationId" AND kind = 'RENTAL' AND status = 'PAID';
        SELECT paid - COALESCE(sum(refund.amount), 0) INTO paid FROM payments refund JOIN payments parent ON parent.id = refund."originalPaymentId"
          WHERE parent."reservationId" = NEW."reservationId" AND parent.kind = 'RENTAL' AND refund.status = 'PAID';
        SELECT paid + COALESCE(sum(amount), 0) INTO paid FROM deposit_applications WHERE "reservationId" = NEW."reservationId" AND "voidedAt" IS NULL AND id <> NEW.id;
        SELECT booking."totalPrice" + COALESCE(sum(amount), 0) INTO applied FROM reservation_charges WHERE "reservationId" = NEW."reservationId" AND "voidedAt" IS NULL;
        IF paid + NEW.amount > applied THEN
          RAISE EXCEPTION 'Reservation is already paid' USING ERRCODE = '23514', CONSTRAINT = 'deposit_application_limit';
        END IF;
        RETURN NEW;
      END $$;

CREATE FUNCTION public.guard_itinerary_removal() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      DECLARE expected_branch uuid; next_branch uuid;
      BEGIN
        IF OLD.status <> 'CONFIRMED' OR NEW.status = 'CONFIRMED' OR OLD."pickupAt" IS NOT NULL THEN RETURN NEW; END IF;
        SELECT "branchId" INTO expected_branch FROM vehicles WHERE id = OLD."vehicleId" FOR UPDATE;
        SELECT COALESCE((SELECT r."returnBranchId" FROM reservations r WHERE r."vehicleId" = OLD."vehicleId"
          AND r.status = 'CONFIRMED' AND r.id <> OLD.id AND r."endAt" <= OLD."startAt"
          ORDER BY r."endAt" DESC LIMIT 1), expected_branch) INTO expected_branch;
        SELECT r."pickupBranchId" INTO next_branch FROM reservations r WHERE r."vehicleId" = OLD."vehicleId"
          AND r.status = 'CONFIRMED' AND r.id <> OLD.id AND r."startAt" >= OLD."endAt"
          ORDER BY r."startAt" LIMIT 1;
        IF next_branch IS NOT NULL AND next_branch <> expected_branch THEN
          RAISE EXCEPTION 'Removal strands the next reservation at another branch'
            USING ERRCODE = '23P01', CONSTRAINT = 'rental_branch_itinerary';
        END IF;
        RETURN NEW;
      END $$;

CREATE FUNCTION public.guard_payment() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      DECLARE booking_currency char(3); booking_total numeric; booking_status varchar; booking_deposit numeric;
        original record; refunded numeric; collected numeric;
      BEGIN
        -- Serialize settlement and refund totals, including direct SQL writes.
        SELECT currency, "totalPrice", status, "depositAmountSnapshot" INTO booking_currency, booking_total, booking_status, booking_deposit
          FROM reservations WHERE id = NEW."reservationId" FOR UPDATE;
        SELECT booking_total + COALESCE(sum(amount), 0) INTO booking_total FROM reservation_charges
          WHERE "reservationId" = NEW."reservationId" AND "voidedAt" IS NULL;
        IF NEW.currency IS DISTINCT FROM booking_currency THEN
          RAISE EXCEPTION 'Currency differs from reservation' USING ERRCODE = '23514', CONSTRAINT = 'payment_currency';
        END IF;
        IF TG_OP = 'UPDATE' THEN
          IF OLD.status <> 'PENDING' AND NEW IS DISTINCT FROM OLD THEN
            RAISE EXCEPTION 'Processed payments are immutable' USING ERRCODE = '23514', CONSTRAINT = 'payment_immutable';
          END IF;
          IF NEW.kind <> OLD.kind OR NEW."reservationId" <> OLD."reservationId" OR NEW.amount <> OLD.amount OR
             NEW.currency <> OLD.currency OR NEW.method <> OLD.method OR
             NEW."originalPaymentId" IS DISTINCT FROM OLD."originalPaymentId" THEN
            RAISE EXCEPTION 'Payment terms are immutable' USING ERRCODE = '23514', CONSTRAINT = 'payment_immutable';
          END IF;
        END IF;
        IF NEW.kind = 'REFUND' THEN
          SELECT id, kind, status, "reservationId", currency, amount INTO original FROM payments WHERE id = NEW."originalPaymentId" FOR UPDATE;
          IF original.id IS NULL OR original.kind = 'REFUND' OR original.status <> 'PAID'
            OR original."reservationId" <> NEW."reservationId" OR original.currency <> NEW.currency THEN
            RAISE EXCEPTION 'Invalid refund source' USING ERRCODE = '23514', CONSTRAINT = 'payment_refund_limit';
          END IF;
          IF NEW.status = 'PAID' THEN
            SELECT COALESCE(sum(amount), 0) INTO refunded FROM payments
              WHERE "originalPaymentId" = original.id AND status = 'PAID' AND id <> NEW.id;
            SELECT refunded + COALESCE(sum(amount), 0) INTO refunded FROM deposit_applications
              WHERE "paymentId" = original.id AND "voidedAt" IS NULL;
            IF refunded + NEW.amount > original.amount THEN
              RAISE EXCEPTION 'Refund exceeds paid amount' USING ERRCODE = '23514', CONSTRAINT = 'payment_refund_limit';
            END IF;
          END IF;
        ELSE
          IF NEW.status = 'PAID' AND booking_status IN ('CANCELLED', 'NO_SHOW') THEN
            RAISE EXCEPTION 'Reservation is closed' USING ERRCODE = '23514', CONSTRAINT = 'payment_rental_limit';
          END IF;
          IF NEW.kind = 'DEPOSIT' AND NEW.status = 'PAID' THEN
            SELECT COALESCE(sum(p.amount), 0) INTO collected FROM payments p
              WHERE p."reservationId" = NEW."reservationId" AND p.kind = 'DEPOSIT' AND p.status = 'PAID' AND p.id <> NEW.id;
            SELECT collected - COALESCE(sum(refund.amount), 0) INTO collected FROM payments refund
              JOIN payments parent ON parent.id = refund."originalPaymentId"
              WHERE parent."reservationId" = NEW."reservationId" AND parent.kind = 'DEPOSIT' AND refund.status = 'PAID';
            IF collected + NEW.amount > booking_deposit THEN
              RAISE EXCEPTION 'Deposit exceeds agreed amount' USING ERRCODE = '23514', CONSTRAINT = 'payment_deposit_limit';
            END IF;
          END IF;
          IF NEW.kind = 'RENTAL' AND NEW.status = 'PAID' THEN
            SELECT COALESCE(sum(p.amount), 0) INTO collected FROM payments p
              WHERE p."reservationId" = NEW."reservationId" AND p.kind = 'RENTAL' AND p.status = 'PAID' AND p.id <> NEW.id;
            SELECT collected - COALESCE(sum(refund.amount), 0) INTO collected FROM payments refund
              JOIN payments parent ON parent.id = refund."originalPaymentId"
              WHERE parent."reservationId" = NEW."reservationId" AND parent.kind = 'RENTAL' AND refund.status = 'PAID';
            SELECT collected + COALESCE(sum(amount), 0) INTO collected FROM deposit_applications
              WHERE "reservationId" = NEW."reservationId" AND "voidedAt" IS NULL;
            IF collected + NEW.amount > booking_total THEN
              RAISE EXCEPTION 'Rental payments exceed reservation price' USING ERRCODE = '23514', CONSTRAINT = 'payment_rental_limit';
            END IF;
          END IF;
        END IF;
        RETURN NEW;
      END $$;

CREATE FUNCTION public.guard_rental_calendar() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      BEGIN
        IF TG_TABLE_NAME = 'reservations' THEN
          IF NEW.status <> 'CONFIRMED' THEN RETURN NEW; END IF;
        END IF;
        -- Both kinds of writes serialize on the same vehicle, including direct SQL writes.
        PERFORM id FROM vehicles WHERE id = NEW."vehicleId" FOR UPDATE;
        IF TG_TABLE_NAME = 'reservations' THEN
          IF EXISTS (SELECT 1 FROM vehicle_blocks b WHERE b."vehicleId" = NEW."vehicleId"
            AND b."startAt" < NEW."endAt" AND b."endAt" > NEW."startAt") THEN
            RAISE EXCEPTION 'Reservation overlaps maintenance'
              USING ERRCODE = '23P01', CONSTRAINT = 'rental_calendar_no_overlap';
          END IF;
          IF (
            COALESCE((SELECT r."returnBranchId" FROM reservations r WHERE r."vehicleId" = NEW."vehicleId" AND r.status = 'CONFIRMED' AND r.id <> NEW.id
              AND r."endAt" <= NEW."startAt" ORDER BY r."endAt" DESC LIMIT 1), (SELECT "branchId" FROM vehicles WHERE id = NEW."vehicleId")) <> NEW."pickupBranchId" OR
            (SELECT r."pickupBranchId" FROM reservations r WHERE r."vehicleId" = NEW."vehicleId" AND r.status = 'CONFIRMED' AND r.id <> NEW.id
              AND r."startAt" >= NEW."endAt" ORDER BY r."startAt" LIMIT 1) <> NEW."returnBranchId"
          ) THEN
            RAISE EXCEPTION 'Branch itinerary conflicts with existing reservations'
              USING ERRCODE = '23P01', CONSTRAINT = 'rental_branch_itinerary';
          END IF;
        ELSE
          IF EXISTS (SELECT 1 FROM reservations r WHERE r."vehicleId" = NEW."vehicleId" AND r.status = 'CONFIRMED'
            AND r."startAt" < NEW."endAt" AND r."endAt" > NEW."startAt") THEN
            RAISE EXCEPTION 'Maintenance overlaps reservation'
              USING ERRCODE = '23P01', CONSTRAINT = 'rental_calendar_no_overlap';
          END IF;
        END IF;
        RETURN NEW;
      END $$;

CREATE FUNCTION public.guard_reservation_charge() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      DECLARE booking_currency char(3); booking_total numeric; booking_status varchar; billed numeric; paid numeric;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Use an audited void instead of deleting charges' USING ERRCODE = '23514', CONSTRAINT = 'charge_immutable';
        END IF;
        SELECT currency, "totalPrice", status INTO booking_currency, booking_total, booking_status
          FROM reservations WHERE id = NEW."reservationId" FOR UPDATE;
        IF NEW.currency IS DISTINCT FROM booking_currency THEN
          RAISE EXCEPTION 'Charge currency differs from booking' USING ERRCODE = '23514', CONSTRAINT = 'charge_currency';
        END IF;
        IF TG_OP = 'INSERT' THEN
          IF booking_status IN ('CANCELLED', 'NO_SHOW') OR NEW."voidedAt" IS NOT NULL THEN
            RAISE EXCEPTION 'Cannot charge a closed reservation' USING ERRCODE = '23514', CONSTRAINT = 'charge_closed';
          END IF;
        ELSE
          IF NEW.id <> OLD.id OR NEW."reservationId" <> OLD."reservationId" OR NEW.kind <> OLD.kind OR NEW.description <> OLD.description
            OR NEW.amount <> OLD.amount OR NEW.currency <> OLD.currency OR NEW."recordedBy" <> OLD."recordedBy" OR NEW."createdAt" <> OLD."createdAt"
            OR (OLD."voidedAt" IS NOT NULL AND NEW IS DISTINCT FROM OLD) THEN
            RAISE EXCEPTION 'Charge terms are immutable' USING ERRCODE = '23514', CONSTRAINT = 'charge_immutable';
          END IF;
        END IF;
        SELECT booking_total + COALESCE(sum(amount), 0) INTO billed FROM reservation_charges
          WHERE "reservationId" = NEW."reservationId" AND "voidedAt" IS NULL AND id <> NEW.id;
        IF NEW."voidedAt" IS NULL THEN billed := billed + NEW.amount; END IF;
        IF billed > 99999999.99 THEN
          RAISE EXCEPTION 'Bill exceeds supported amount' USING ERRCODE = '23514', CONSTRAINT = 'charge_total_limit';
        END IF;
        SELECT COALESCE(sum(amount), 0) INTO paid FROM payments
          WHERE "reservationId" = NEW."reservationId" AND kind = 'RENTAL' AND status = 'PAID';
        SELECT paid - COALESCE(sum(refund.amount), 0) INTO paid FROM payments refund
          JOIN payments parent ON parent.id = refund."originalPaymentId"
          WHERE parent."reservationId" = NEW."reservationId" AND parent.kind = 'RENTAL' AND refund.status = 'PAID';
        SELECT paid + COALESCE(sum(amount), 0) INTO paid FROM deposit_applications
          WHERE "reservationId" = NEW."reservationId" AND "voidedAt" IS NULL;
        IF NEW."voidedAt" IS NOT NULL AND EXISTS (SELECT 1 FROM deposit_applications
          WHERE "chargeId" = NEW.id AND "voidedAt" IS NULL) THEN
          RAISE EXCEPTION 'Void deposit applications before voiding their charge' USING ERRCODE = '23514', CONSTRAINT = 'charge_paid_limit';
        END IF;
        IF paid > billed THEN
          RAISE EXCEPTION 'Refund collected amounts before voiding a charge' USING ERRCODE = '23514', CONSTRAINT = 'charge_paid_limit';
        END IF; RETURN NEW;
      END $$;

CREATE FUNCTION public.guard_reservation_opening_hours() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
        IF NEW.status = 'CONFIRMED' AND
          (NOT branch_open_at(NEW."pickupBranchId", NEW."startAt") OR NOT branch_open_at(NEW."returnBranchId", NEW."endAt")) THEN
          RAISE EXCEPTION 'Branch is closed at the selected handover time'
            USING ERRCODE = '23514', CONSTRAINT = 'reservation_branch_open';
        END IF;
        RETURN NEW;
      END $$;

CREATE FUNCTION public.guard_vehicle_service_record() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      DECLARE vehicle_currency char(3); vehicle_odometer integer; vehicle_status varchar;
      BEGIN
        IF TG_OP = 'DELETE' THEN
          RAISE EXCEPTION 'Service history cannot be deleted' USING ERRCODE = '23514', CONSTRAINT = 'service_immutable';
        END IF;
        IF TG_OP = 'UPDATE' THEN
          -- Preserve the record when its optional planned block is removed.
          IF NEW."vehicleBlockId" IS NULL AND (to_jsonb(NEW) - 'vehicleBlockId') = (to_jsonb(OLD) - 'vehicleBlockId') THEN RETURN NEW; END IF;
          RAISE EXCEPTION 'Service history is immutable' USING ERRCODE = '23514', CONSTRAINT = 'service_immutable';
        END IF;
        SELECT currency, "odometerKm", status INTO vehicle_currency, vehicle_odometer, vehicle_status FROM vehicles WHERE id = NEW."vehicleId" FOR UPDATE;
        IF NEW."completedAt" > clock_timestamp() OR NEW.currency IS DISTINCT FROM vehicle_currency OR vehicle_status = 'RENTED' THEN
          RAISE EXCEPTION 'Invalid completion time, currency or vehicle state' USING ERRCODE = '23514', CONSTRAINT = 'service_vehicle_state';
        END IF;
        IF NEW."odometerKm" > vehicle_odometer OR EXISTS (
          SELECT 1 FROM vehicle_service_records r WHERE r."vehicleId" = NEW."vehicleId" AND
            ((r."completedAt" <= NEW."completedAt" AND r."odometerKm" > NEW."odometerKm") OR
             (r."completedAt" >= NEW."completedAt" AND r."odometerKm" < NEW."odometerKm"))) THEN
          RAISE EXCEPTION 'Service odometer conflicts with history' USING ERRCODE = '23514', CONSTRAINT = 'service_odometer_history';
        END IF;
        IF NEW."vehicleBlockId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM vehicle_blocks b
          WHERE b.id = NEW."vehicleBlockId" AND b."vehicleId" = NEW."vehicleId" AND b."startAt" <= NEW."completedAt") THEN
          RAISE EXCEPTION 'Service block differs from vehicle or completion time' USING ERRCODE = '23514', CONSTRAINT = 'service_block_match';
        END IF; RETURN NEW;
      END $$;

CREATE FUNCTION public.guard_vehicle_vin() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      BEGIN
        IF (TG_OP = 'INSERT' AND NEW.vin IS NULL)
          OR (TG_OP = 'UPDATE' AND OLD.vin IS NOT NULL AND NEW.vin IS NULL)
        THEN
          RAISE EXCEPTION 'VIN is required for new vehicles and cannot be removed'
            USING ERRCODE = '23514', CONSTRAINT = 'vehicles_vin_required';
        END IF;
        RETURN NEW;
      END $$;

CREATE FUNCTION public.next_reservation_number() RETURNS character varying
    LANGUAGE sql
    AS $$
          SELECT ('HZ-' || nextval('reservation_number_seq'::regclass)::text)::varchar
        $$;

CREATE FUNCTION public.prevent_branch_deactivation_with_rentals() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
        IF EXISTS (SELECT 1 FROM vehicles v WHERE v."branchId" = OLD.id AND v.status = 'RENTED')
          OR EXISTS (SELECT 1 FROM reservations r WHERE
            (r."pickupBranchId" = OLD.id OR r."returnBranchId" = OLD.id) AND r.status = 'CONFIRMED'
            AND (r."endAt" > CURRENT_TIMESTAMP OR (r."pickupAt" IS NOT NULL AND r."returnAt" IS NULL))) THEN
          RAISE EXCEPTION 'Branch has active or future rentals' USING ERRCODE = '23514', CONSTRAINT = 'branch_active_rentals';
        END IF;
        RETURN NEW;
      END $$;

CREATE FUNCTION public.protect_agreed_deposit() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
        IF NEW."depositAmountSnapshot" IS DISTINCT FROM OLD."depositAmountSnapshot" THEN
          RAISE EXCEPTION 'Agreed deposit is immutable' USING ERRCODE = '23514', CONSTRAINT = 'deposit_snapshot_immutable';
        END IF; RETURN NEW;
      END $$;

CREATE FUNCTION public.protect_charge_source() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
        IF NEW.source IS DISTINCT FROM OLD.source THEN
          RAISE EXCEPTION 'Charge source is immutable' USING ERRCODE = '23514', CONSTRAINT = 'charge_immutable';
        END IF;
        RETURN NEW;
      END $$;

CREATE FUNCTION public.protect_reservation_number() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
        IF NEW."reservationNumber" IS DISTINCT FROM OLD."reservationNumber" THEN
          RAISE EXCEPTION 'Reservation number is immutable' USING ERRCODE = '23514', CONSTRAINT = 'reservation_number_immutable';
        END IF;
        RETURN NEW;
      END $$;

CREATE FUNCTION public.protect_reservation_terms() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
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

CREATE FUNCTION public.record_reservation_cancellation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
        IF NEW.status = 'CANCELLED' AND NEW."cancelledAt" IS NULL THEN NEW."cancelledAt" := clock_timestamp(); END IF;
        RETURN NEW;
      END $$;

CREATE FUNCTION public.reject_processed_payment_deletion() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ BEGIN
        IF OLD.status <> 'PENDING' THEN
          RAISE EXCEPTION 'Processed payments cannot be deleted' USING ERRCODE = '23514', CONSTRAINT = 'payment_immutable';
        END IF;
        RETURN OLD;
      END $$;

CREATE FUNCTION public.sync_vehicle_branch() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
      DECLARE resolved_id uuid;
      BEGIN
        SELECT id INTO resolved_id FROM branches WHERE name = NEW."branchName";
        IF resolved_id IS NULL THEN
          RAISE EXCEPTION 'Unknown branch' USING ERRCODE = '23503';
        END IF;
        IF TG_OP = 'INSERT' AND NEW."branchId" IS NOT NULL AND NEW."branchId" <> resolved_id THEN
          RAISE EXCEPTION 'Branch identifier and name disagree' USING ERRCODE = '23514';
        END IF;
        IF TG_OP = 'UPDATE' AND NEW."branchName" = OLD."branchName"
          AND NEW."branchId" IS DISTINCT FROM OLD."branchId" AND NEW."branchId" <> resolved_id THEN
          RAISE EXCEPTION 'Branch identifier and name disagree' USING ERRCODE = '23514';
        END IF;
        NEW."branchId" := resolved_id;
        RETURN NEW;
      END $$;

CREATE FUNCTION public.valid_branch_opening_hours(hours jsonb) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    AS $_$
      DECLARE period jsonb; other_period jsonb; index integer; other_index integer;
      BEGIN
        IF hours IS NULL THEN RETURN true; END IF;
        IF jsonb_typeof(hours) <> 'array' THEN RETURN false; END IF;
        IF jsonb_array_length(hours) > 42 THEN RETURN false; END IF;
        FOR period, index IN SELECT value, ordinality::integer FROM jsonb_array_elements(hours) WITH ORDINALITY LOOP
          IF jsonb_typeof(period) <> 'object' OR NOT (period ?& ARRAY['dayOfWeek','opensAt','closesAt'])
            OR period - ARRAY['dayOfWeek','opensAt','closesAt'] <> '{}'::jsonb THEN RETURN false; END IF;
          IF jsonb_typeof(period->'dayOfWeek') <> 'number' OR (period->>'dayOfWeek') !~ '^[1-7]$'
            OR jsonb_typeof(period->'opensAt') <> 'string' OR jsonb_typeof(period->'closesAt') <> 'string'
            OR (period->>'opensAt') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
            OR (period->>'closesAt') !~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$'
            OR (period->>'opensAt') >= (period->>'closesAt') THEN RETURN false; END IF;
          FOR other_period, other_index IN SELECT value, ordinality::integer FROM jsonb_array_elements(hours) WITH ORDINALITY LOOP
            IF other_index < index AND other_period->>'dayOfWeek' = period->>'dayOfWeek'
              AND other_period->>'opensAt' < period->>'closesAt' AND other_period->>'closesAt' > period->>'opensAt'
              THEN RETURN false; END IF;
          END LOOP;
        END LOOP;
        RETURN true;
      END $_$;

CREATE FUNCTION public.valid_branch_time_zone(zone character varying) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
        SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = zone)
      $$;

CREATE TABLE public.audit_logs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "actorUserId" uuid NOT NULL,
    source character varying(32) NOT NULL,
    action character varying(80) NOT NULL,
    "entityType" character varying(80) NOT NULL,
    "entityId" character varying(120),
    metadata jsonb,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT audit_logs_source_check CHECK ("source" IN ('MCP','REST'))
);

CREATE TABLE public.auth_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "userId" uuid NOT NULL,
    "tokenHash" character(64) NOT NULL,
    "expiresAt" timestamp with time zone NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.branches (
    name character varying(120) NOT NULL,
    address character varying(240),
    latitude numeric(9,6),
    longitude numeric(9,6),
    "isActive" boolean DEFAULT true NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "openingHours" jsonb,
    "timeZone" character varying(80) DEFAULT 'Europe/Prague'::character varying NOT NULL,
    CONSTRAINT chk_branch_opening_hours CHECK (valid_branch_opening_hours("openingHours")),
    CONSTRAINT chk_branch_time_zone CHECK (valid_branch_time_zone("timeZone")),
    CONSTRAINT chk_branches_coordinates CHECK ((((latitude IS NULL) = (longitude IS NULL)) AND ((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)) AND ((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric))))
);

CREATE TABLE public.customer_profiles (
    "userId" uuid NOT NULL,
    phone character varying(32),
    "driverLicenseNumber" character varying(40),
    "driverLicenseVerifiedAt" timestamp with time zone,
    "driverLicenseVerifiedBy" uuid,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    "driverLicenseValidUntil" date,
    "driverLicenseCategories" character varying(4)[] DEFAULT '{}'::character varying[] NOT NULL,
    "dateOfBirth" date,
    CONSTRAINT chk_customer_birth_date CHECK ("dateOfBirth" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date),
    CONSTRAINT chk_customer_license CHECK ((("driverLicenseNumber")::text ~ '^[A-Z0-9][A-Z0-9 -]{3,38}[A-Z0-9]$'::text)),
    CONSTRAINT chk_customer_phone CHECK (((phone)::text ~ '^\\+?[0-9][0-9 ()-]{5,30}[0-9]$'::text)),
    CONSTRAINT chk_customer_verification CHECK (((("driverLicenseVerifiedAt" IS NULL) = ("driverLicenseVerifiedBy" IS NULL)) AND (("driverLicenseVerifiedAt" IS NULL) OR ("driverLicenseNumber" IS NOT NULL)))),
    CONSTRAINT chk_license_categories CHECK ("driverLicenseCategories" <@ ARRAY['AM','A1','A2','A','B1','B','BE','C1','C1E','C','CE','D1','D1E','D','DE','T']::varchar[] AND array_position("driverLicenseCategories", NULL) IS NULL),
    CONSTRAINT chk_license_details CHECK ("driverLicenseNumber" IS NOT NULL OR ("driverLicenseValidUntil" IS NULL AND cardinality("driverLicenseCategories") = 0)),
    CONSTRAINT chk_verified_license_details CHECK ("driverLicenseVerifiedAt" IS NULL OR ("driverLicenseValidUntil" IS NOT NULL AND cardinality("driverLicenseCategories") > 0))
);

CREATE TABLE public.deposit_applications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "paymentId" uuid NOT NULL,
    "reservationId" uuid NOT NULL,
    "chargeId" uuid NOT NULL,
    amount numeric(10,2) NOT NULL,
    currency character(3) NOT NULL,
    "recordedBy" uuid NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "voidedAt" timestamp with time zone,
    "voidedBy" uuid,
    CONSTRAINT chk_deposit_application_amount CHECK (amount > 0 AND amount <= 99999999.99),
    CONSTRAINT chk_deposit_application_currency CHECK (currency ~ '^[A-Z]{3}$'),
    CONSTRAINT chk_deposit_application_void CHECK (("voidedAt" IS NULL) = ("voidedBy" IS NULL))
);

CREATE TABLE public.oauth_clients (
    "clientId" uuid NOT NULL,
    "clientName" character varying(120) NOT NULL,
    "redirectUris" jsonb NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.oauth_grants (
    "tokenHash" character(64) NOT NULL,
    type character varying(16) NOT NULL,
    "clientId" uuid NOT NULL,
    "userId" uuid,
    resource character varying(2048) NOT NULL,
    scope character varying(255) NOT NULL,
    "redirectUri" character varying(2048),
    "codeChallenge" character varying(128),
    state character varying(512),
    "expiresAt" timestamp with time zone NOT NULL,
    "authVersion" integer,
    "familyId" uuid,
    "usedAt" timestamp with time zone,
    CONSTRAINT oauth_grants_type_check CHECK ("type" IN ('AUTH_REQUEST','CODE','ACCESS','REFRESH'))
);

CREATE TABLE public.payments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "reservationId" uuid NOT NULL,
    kind character varying(16) NOT NULL,
    status character varying(16) DEFAULT 'PENDING'::character varying NOT NULL,
    method character varying(20) NOT NULL,
    amount numeric(10,2) NOT NULL,
    currency character(3) NOT NULL,
    "originalPaymentId" uuid,
    "paidAt" timestamp with time zone,
    "recordedBy" uuid NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_payment_amount CHECK (((amount > (0)::numeric) AND (amount <= 99999999.99))),
    CONSTRAINT chk_payment_not_self_refund CHECK ((("originalPaymentId" IS NULL) OR ("originalPaymentId" <> id))),
    CONSTRAINT chk_payment_original CHECK ((((kind)::text = 'REFUND'::text) = ("originalPaymentId" IS NOT NULL))),
    CONSTRAINT chk_payment_paid_at CHECK ((((status)::text = 'PAID'::text) = ("paidAt" IS NOT NULL))),
    CONSTRAINT payments_currency_check CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT payments_kind_check CHECK ("kind" IN ('RENTAL','DEPOSIT','REFUND')),
    CONSTRAINT payments_method_check CHECK ("method" IN ('CASH','BANK_TRANSFER','SIMULATED')),
    CONSTRAINT payments_status_check CHECK ("status" IN ('PENDING','PAID','FAILED'))
);

CREATE TABLE public.reservation_charges (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "reservationId" uuid NOT NULL,
    kind character varying(20) NOT NULL,
    description character varying(500) NOT NULL,
    amount numeric(10,2) NOT NULL,
    currency character(3) NOT NULL,
    "recordedBy" uuid NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "voidedAt" timestamp with time zone,
    "voidedBy" uuid,
    source character varying(20),
    CONSTRAINT chk_charge_amount CHECK (amount > 0 AND amount <= 99999999.99),
    CONSTRAINT chk_charge_currency CHECK (currency ~ '^[A-Z]{3}$'),
    CONSTRAINT chk_charge_description CHECK (length(btrim(description)) > 0),
    CONSTRAINT chk_charge_kind CHECK (kind IN ('MILEAGE','LATE_RETURN','FUEL','DAMAGE','ACCESSORY','OTHER')),
    CONSTRAINT chk_charge_source CHECK (source IN ('RETURN_MILEAGE','RETURN_LATE')),
    CONSTRAINT chk_charge_void CHECK (("voidedAt" IS NULL) = ("voidedBy" IS NULL))
);

CREATE TABLE public.reservation_idempotency (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "userId" uuid NOT NULL,
    key character varying(128) NOT NULL,
    "requestHash" character(64) NOT NULL,
    "reservationId" uuid,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.reservations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "vehicleId" uuid NOT NULL,
    "customerName" character varying(120) NOT NULL,
    "customerEmail" character varying(254) NOT NULL,
    "startAt" timestamp with time zone NOT NULL,
    "endAt" timestamp with time zone NOT NULL,
    "totalPrice" numeric(10,2) NOT NULL,
    status character varying(32) DEFAULT 'CONFIRMED'::character varying NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "pickupAt" timestamp with time zone,
    "pickupOdometerKm" integer,
    "returnAt" timestamp with time zone,
    "returnOdometerKm" integer,
    "customerUserId" uuid,
    "dailyRateSnapshot" numeric(10,2) NOT NULL,
    "rentalDays" integer NOT NULL,
    currency character(3) DEFAULT 'CZK'::bpchar NOT NULL,
    "vehicleSnapshot" jsonb NOT NULL,
    "pickupBranchId" uuid NOT NULL,
    "returnBranchId" uuid NOT NULL,
    "pickupBranchNameSnapshot" character varying(120) NOT NULL,
    "returnBranchNameSnapshot" character varying(120) NOT NULL,
    "pickupFuelPercent" smallint,
    "returnFuelPercent" smallint,
    "pickupConditionNotes" character varying(2000),
    "returnConditionNotes" character varying(2000),
    "depositAmountSnapshot" numeric(10,2) DEFAULT 0 NOT NULL,
    "cancelledAt" timestamp with time zone,
    "cancellationReason" character varying(500),
    "includedKmSnapshot" integer,
    "extraKmRateSnapshot" numeric(10,2) DEFAULT 0 NOT NULL,
    "lateReturnHourlyRateSnapshot" numeric(10,2) DEFAULT 0 NOT NULL,
    "driverVerificationSnapshot" jsonb,
    "reservationNumber" character varying(32) DEFAULT public.next_reservation_number() NOT NULL,
    CONSTRAINT chk_reservation_interval CHECK (("endAt" > "startAt")),
    CONSTRAINT chk_reservation_number CHECK ("reservationNumber" ~ '^HZ-[0-9]+$'),
    CONSTRAINT chk_reservation_rental_rules CHECK ("includedKmSnapshot" >= 0 AND "extraKmRateSnapshot" BETWEEN 0 AND 99999999.99 AND "lateReturnHourlyRateSnapshot" BETWEEN 0 AND 99999999.99),
    CONSTRAINT chk_reservations_cancellation CHECK ((status = 'CANCELLED') = ("cancelledAt" IS NOT NULL) AND ("cancellationReason" IS NULL OR (status = 'CANCELLED' AND length(btrim("cancellationReason")) > 0))),
    CONSTRAINT chk_reservations_currency CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT chk_reservations_daily_rate_snapshot CHECK (("dailyRateSnapshot" >= (0)::numeric)),
    CONSTRAINT chk_reservations_deposit CHECK ("depositAmountSnapshot" >= 0 AND "depositAmountSnapshot" <= 99999999.99),
    CONSTRAINT chk_reservations_handover CHECK (((("pickupAt" IS NOT NULL) OR (("pickupFuelPercent" IS NULL) AND ("pickupConditionNotes" IS NULL))) AND (("returnAt" IS NOT NULL) OR (("returnFuelPercent" IS NULL) AND ("returnConditionNotes" IS NULL))))),
    CONSTRAINT chk_reservations_lifecycle CHECK ((status = 'CONFIRMED' AND "returnAt" IS NULL) OR (status = 'COMPLETED' AND "pickupAt" IS NOT NULL AND "returnAt" IS NOT NULL) OR (status IN ('CANCELLED','NO_SHOW') AND "pickupAt" IS NULL AND "returnAt" IS NULL)),
    CONSTRAINT chk_reservations_odometer_progress CHECK ((("returnOdometerKm" IS NULL) OR ("pickupOdometerKm" IS NULL) OR ("returnOdometerKm" >= "pickupOdometerKm"))),
    CONSTRAINT chk_reservations_pickup_fuel CHECK ((("pickupFuelPercent" >= 0) AND ("pickupFuelPercent" <= 100))),
    CONSTRAINT chk_reservations_pickup_odometer CHECK ((("pickupOdometerKm" IS NULL) OR ("pickupOdometerKm" >= 0))),
    CONSTRAINT chk_reservations_pickup_pair CHECK ((("pickupAt" IS NULL) = ("pickupOdometerKm" IS NULL))),
    CONSTRAINT chk_reservations_rental_days CHECK (("rentalDays" > 0)),
    CONSTRAINT chk_reservations_return_after_pickup CHECK ((("returnAt" IS NULL) OR ("returnAt" >= "pickupAt"))),
    CONSTRAINT chk_reservations_return_fuel CHECK ((("returnFuelPercent" >= 0) AND ("returnFuelPercent" <= 100))),
    CONSTRAINT chk_reservations_return_odometer CHECK ((("returnOdometerKm" IS NULL) OR ("returnOdometerKm" >= 0))),
    CONSTRAINT chk_reservations_return_pair CHECK ((("returnAt" IS NULL) = ("returnOdometerKm" IS NULL))),
    CONSTRAINT chk_reservations_return_requires_pickup CHECK ((("returnAt" IS NULL) OR ("pickupAt" IS NOT NULL))),
    CONSTRAINT reservations_status_check CHECK ("status" IN ('CONFIRMED','CANCELLED','COMPLETED','NO_SHOW')),
    CONSTRAINT "reservations_totalPrice_check" CHECK (("totalPrice" >= (0)::numeric))
);

CREATE SEQUENCE public.reservation_number_seq
    START WITH 100000
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

ALTER SEQUENCE public.reservation_number_seq OWNED BY public.reservations."reservationNumber";

CREATE TABLE public.users (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "fullName" character varying(120) NOT NULL,
    email character varying(254) NOT NULL,
    "passwordHash" character varying(255) NOT NULL,
    role character varying(32) DEFAULT 'CUSTOMER'::character varying NOT NULL,
    "isActive" boolean DEFAULT true NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    "authVersion" integer DEFAULT 0 NOT NULL,
    CONSTRAINT users_role_check CHECK ("role" IN ('CUSTOMER','ADMIN'))
);

CREATE TABLE public.vehicle_blocks (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "vehicleId" uuid NOT NULL,
    "startAt" timestamp with time zone NOT NULL,
    "endAt" timestamp with time zone NOT NULL,
    reason character varying(240) NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_vehicle_blocks_interval CHECK (("endAt" > "startAt")),
    CONSTRAINT chk_vehicle_blocks_reason CHECK ((length(TRIM(BOTH FROM reason)) > 0))
);

CREATE TABLE public.vehicle_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "vehicleId" uuid NOT NULL,
    "eventType" character varying(32) NOT NULL,
    status character varying(32),
    "odometerKm" integer,
    "branchName" character varying(120),
    latitude numeric(9,6),
    longitude numeric(9,6),
    metadata jsonb,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "actorUserId" uuid,
    CONSTRAINT chk_vehicle_events_coordinates CHECK ((((latitude IS NULL) = (longitude IS NULL)) AND ((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)) AND ((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)))),
    CONSTRAINT "vehicle_events_eventType_check" CHECK ("eventType" IN ('VEHICLE_CREATED','FLEET_UPDATED','RENTAL_PICKUP','RENTAL_RETURN'))
);

CREATE TABLE public.vehicle_images (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "vehicleId" uuid NOT NULL,
    url character varying(2048) NOT NULL,
    "position" smallint NOT NULL,
    description character varying(240) NOT NULL,
    CONSTRAINT chk_vehicle_image_description CHECK (length(btrim(description)) > 0),
    CONSTRAINT chk_vehicle_image_position CHECK (position BETWEEN 0 AND 19),
    CONSTRAINT chk_vehicle_image_url CHECK (url ~ '^https?://[^[:space:]]+$')
);

CREATE TABLE public.vehicle_service_records (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    "vehicleId" uuid NOT NULL,
    "vehicleBlockId" uuid,
    "completedAt" timestamp with time zone NOT NULL,
    result character varying(2000) NOT NULL,
    provider character varying(120),
    cost numeric(10,2) NOT NULL,
    currency character(3) NOT NULL,
    "odometerKm" integer NOT NULL,
    "recordedBy" uuid NOT NULL,
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_service_cost CHECK (cost >= 0 AND cost <= 99999999.99),
    CONSTRAINT chk_service_currency CHECK (currency ~ '^[A-Z]{3}$'),
    CONSTRAINT chk_service_odometer CHECK ("odometerKm" >= 0),
    CONSTRAINT chk_service_result CHECK (length(btrim(result)) > 0)
);

CREATE TABLE public.vehicles (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    make character varying(80) NOT NULL,
    model character varying(80) NOT NULL,
    category character varying(32) NOT NULL,
    transmission character varying(32) NOT NULL,
    "fuelType" character varying(32) NOT NULL,
    seats smallint NOT NULL,
    "dailyRate" numeric(10,2) NOT NULL,
    status character varying(32) DEFAULT 'AVAILABLE'::character varying NOT NULL,
    "isActive" boolean DEFAULT true NOT NULL,
    "odometerKm" integer DEFAULT 0 NOT NULL,
    "branchName" character varying(120) NOT NULL,
    latitude numeric(9,6),
    longitude numeric(9,6),
    "createdAt" timestamp with time zone DEFAULT now() NOT NULL,
    "updatedAt" timestamp with time zone DEFAULT now() NOT NULL,
    "registrationPlate" character varying(20) NOT NULL,
    currency character(3) DEFAULT 'CZK'::bpchar NOT NULL,
    vin character varying(17),
    "branchId" uuid NOT NULL,
    "depositAmount" numeric(10,2) DEFAULT 0 NOT NULL,
    "includedKmPerDay" integer,
    "extraKmRate" numeric(10,2) DEFAULT 0 NOT NULL,
    "lateReturnHourlyRate" numeric(10,2) DEFAULT 0 NOT NULL,
    CONSTRAINT chk_vehicle_rental_rules CHECK ("includedKmPerDay" BETWEEN 0 AND 1000000 AND "extraKmRate" BETWEEN 0 AND 99999999.99 AND "lateReturnHourlyRate" BETWEEN 0 AND 99999999.99),
    CONSTRAINT chk_vehicles_coordinates CHECK ((((latitude IS NULL) = (longitude IS NULL)) AND ((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric)) AND ((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric)))),
    CONSTRAINT chk_vehicles_currency CHECK ((currency ~ '^[A-Z]{3}$'::text)),
    CONSTRAINT chk_vehicles_deposit CHECK ("depositAmount" >= 0 AND "depositAmount" <= 99999999.99),
    CONSTRAINT chk_vehicles_vin_format CHECK (((vin IS NULL) OR ((vin)::text ~ '^[A-HJ-NPR-Z0-9]{17}$'::text))),
    CONSTRAINT vehicles_category_check CHECK ("category" IN ('ECONOMY','COMPACT','SUV','VAN','PREMIUM')),
    CONSTRAINT "vehicles_dailyRate_check" CHECK (("dailyRate" >= (0)::numeric)),
    CONSTRAINT "vehicles_fuelType_check" CHECK ("fuelType" IN ('PETROL','DIESEL','HYBRID','ELECTRIC')),
    CONSTRAINT "vehicles_odometerKm_check" CHECK (("odometerKm" >= 0)),
    CONSTRAINT vehicles_seats_check CHECK ((seats > 0)),
    CONSTRAINT vehicles_status_check CHECK ("status" IN ('AVAILABLE','RENTED','MAINTENANCE','INACTIVE')),
    CONSTRAINT vehicles_transmission_check CHECK ("transmission" IN ('MANUAL','AUTOMATIC'))
);

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.auth_sessions
    ADD CONSTRAINT auth_sessions_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.branches
    ADD CONSTRAINT branches_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.customer_profiles
    ADD CONSTRAINT customer_profiles_pkey PRIMARY KEY ("userId");

ALTER TABLE ONLY public.deposit_applications
    ADD CONSTRAINT deposit_applications_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.oauth_clients
    ADD CONSTRAINT oauth_clients_pkey PRIMARY KEY ("clientId");

ALTER TABLE ONLY public.oauth_grants
    ADD CONSTRAINT oauth_grants_pkey PRIMARY KEY ("tokenHash");

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.reservation_charges
    ADD CONSTRAINT reservation_charges_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.reservation_idempotency
    ADD CONSTRAINT reservation_idempotency_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_no_overlap EXCLUDE USING gist ("vehicleId" WITH =, tstzrange("startAt", "endAt", '[)'::text) WITH &&) WHERE (((status)::text = 'CONFIRMED'::text));

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT reservations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.branches
    ADD CONSTRAINT uq_branches_name UNIQUE (name);

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.vehicle_blocks
    ADD CONSTRAINT vehicle_blocks_no_overlap EXCLUDE USING gist ("vehicleId" WITH =, tstzrange("startAt", "endAt", '[)'::text) WITH &&);

ALTER TABLE ONLY public.vehicle_blocks
    ADD CONSTRAINT vehicle_blocks_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.vehicle_events
    ADD CONSTRAINT vehicle_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.vehicle_images
    ADD CONSTRAINT vehicle_images_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.vehicle_service_records
    ADD CONSTRAINT vehicle_service_records_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.vehicles
    ADD CONSTRAINT vehicles_pkey PRIMARY KEY (id);

CREATE INDEX idx_audit_logs_actor_created_at ON public.audit_logs USING btree ("actorUserId", "createdAt" DESC);

CREATE INDEX idx_audit_logs_entity ON public.audit_logs USING btree ("entityType", "entityId");

CREATE INDEX idx_auth_sessions_expires_at ON public.auth_sessions USING btree ("expiresAt");

CREATE UNIQUE INDEX idx_auth_sessions_token_hash ON public.auth_sessions USING btree ("tokenHash");

CREATE INDEX idx_auth_sessions_user_id ON public.auth_sessions USING btree ("userId");

CREATE INDEX idx_branches_active_name ON public.branches USING btree ("isActive", name);

CREATE UNIQUE INDEX idx_charge_automatic_source ON public.reservation_charges USING btree ("reservationId", source) WHERE (source IS NOT NULL);

CREATE INDEX idx_customer_profiles_verifier ON public.customer_profiles USING btree ("driverLicenseVerifiedBy");

CREATE INDEX idx_deposit_applications_charge ON public.deposit_applications USING btree ("chargeId");

CREATE INDEX idx_deposit_applications_payment ON public.deposit_applications USING btree ("paymentId");

CREATE INDEX idx_deposit_applications_recorder ON public.deposit_applications USING btree ("recordedBy");

CREATE INDEX idx_deposit_applications_reservation ON public.deposit_applications USING btree ("reservationId", "createdAt");

CREATE INDEX idx_deposit_applications_voider ON public.deposit_applications USING btree ("voidedBy");

CREATE INDEX idx_oauth_clients_created_at ON public.oauth_clients USING btree ("createdAt", "clientId");

CREATE INDEX idx_oauth_grants_expiry ON public.oauth_grants USING btree ("expiresAt");

CREATE INDEX idx_oauth_grants_family ON public.oauth_grants USING btree ("familyId") WHERE ("familyId" IS NOT NULL);

CREATE INDEX idx_oauth_grants_user_client ON public.oauth_grants USING btree ("userId", "clientId", type, "expiresAt") WHERE ("userId" IS NOT NULL);

CREATE INDEX idx_payments_original ON public.payments USING btree ("originalPaymentId");

CREATE INDEX idx_payments_recorder ON public.payments USING btree ("recordedBy");

CREATE INDEX idx_payments_reservation_created ON public.payments USING btree ("reservationId", "createdAt");

CREATE INDEX idx_reservation_charges_booking_created ON public.reservation_charges USING btree ("reservationId", "createdAt");

CREATE INDEX idx_reservation_charges_recorder ON public.reservation_charges USING btree ("recordedBy");

CREATE INDEX idx_reservation_charges_voider ON public.reservation_charges USING btree ("voidedBy");

CREATE INDEX idx_reservation_idempotency_created_at ON public.reservation_idempotency USING btree ("createdAt");

CREATE UNIQUE INDEX idx_reservation_idempotency_owner_key ON public.reservation_idempotency USING btree ("userId", key);

CREATE INDEX idx_reservations_customer_email_start_at ON public.reservations USING btree ("customerEmail", "startAt" DESC);

CREATE INDEX idx_reservations_customer_user_start_at ON public.reservations USING btree ("customerUserId", "startAt" DESC);

CREATE UNIQUE INDEX idx_reservations_number ON public.reservations USING btree ("reservationNumber");

CREATE UNIQUE INDEX idx_reservations_open_rental ON public.reservations USING btree ("vehicleId") WHERE (("pickupAt" IS NOT NULL) AND ("returnAt" IS NULL));

CREATE INDEX idx_reservations_pickup_branch ON public.reservations USING btree ("pickupBranchId");

CREATE INDEX idx_reservations_return_branch ON public.reservations USING btree ("returnBranchId");

CREATE INDEX idx_reservations_vehicle_interval ON public.reservations USING btree ("vehicleId", "startAt", "endAt");

CREATE UNIQUE INDEX idx_service_records_block ON public.vehicle_service_records USING btree ("vehicleBlockId") WHERE ("vehicleBlockId" IS NOT NULL);

CREATE INDEX idx_service_records_recorder ON public.vehicle_service_records USING btree ("recordedBy");

CREATE INDEX idx_service_records_vehicle_completed ON public.vehicle_service_records USING btree ("vehicleId", "completedAt");

CREATE UNIQUE INDEX idx_users_email ON public.users USING btree (email);

CREATE INDEX idx_vehicle_blocks_vehicle_dates ON public.vehicle_blocks USING btree ("vehicleId", "startAt", "endAt");

CREATE INDEX idx_vehicle_events_actor_created ON public.vehicle_events USING btree ("actorUserId", "createdAt" DESC);

CREATE INDEX idx_vehicle_events_vehicle_created ON public.vehicle_events USING btree ("vehicleId", "createdAt" DESC);

CREATE UNIQUE INDEX idx_vehicle_images_order ON public.vehicle_images USING btree ("vehicleId", "position");

CREATE INDEX idx_vehicles_active_status ON public.vehicles USING btree ("isActive", status);

CREATE INDEX idx_vehicles_branch_id ON public.vehicles USING btree ("branchId");

CREATE INDEX idx_vehicles_branch_name ON public.vehicles USING btree ("branchName");

CREATE INDEX idx_vehicles_category_daily_rate ON public.vehicles USING btree (category, "dailyRate");

CREATE UNIQUE INDEX idx_vehicles_registration_plate ON public.vehicles USING btree ("registrationPlate");

CREATE UNIQUE INDEX idx_vehicles_vin ON public.vehicles USING btree (vin) WHERE (vin IS NOT NULL);

CREATE TRIGGER capture_driver_verification BEFORE INSERT OR UPDATE ON public.reservations FOR EACH ROW EXECUTE FUNCTION public.capture_driver_verification();

CREATE TRIGGER default_reservation_branches BEFORE INSERT ON public.reservations FOR EACH ROW EXECUTE FUNCTION public.default_reservation_branches();

CREATE TRIGGER guard_customer_profile BEFORE INSERT OR UPDATE ON public.customer_profiles FOR EACH ROW EXECUTE FUNCTION public.guard_customer_profile();

CREATE TRIGGER guard_deposit_application BEFORE INSERT OR DELETE OR UPDATE ON public.deposit_applications FOR EACH ROW EXECUTE FUNCTION public.guard_deposit_application();

CREATE TRIGGER guard_itinerary_removal BEFORE UPDATE OF status ON public.reservations FOR EACH ROW EXECUTE FUNCTION public.guard_itinerary_removal();

CREATE TRIGGER guard_maintenance_calendar BEFORE INSERT OR UPDATE OF "vehicleId", "startAt", "endAt" ON public.vehicle_blocks FOR EACH ROW EXECUTE FUNCTION public.guard_rental_calendar();

CREATE TRIGGER guard_payment BEFORE INSERT OR UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.guard_payment();

CREATE TRIGGER guard_reservation_calendar BEFORE INSERT OR UPDATE OF "vehicleId", "startAt", "endAt", status, "pickupBranchId", "returnBranchId" ON public.reservations FOR EACH ROW EXECUTE FUNCTION public.guard_rental_calendar();

CREATE TRIGGER guard_reservation_charge BEFORE INSERT OR DELETE OR UPDATE ON public.reservation_charges FOR EACH ROW EXECUTE FUNCTION public.guard_reservation_charge();

CREATE TRIGGER guard_reservation_opening_hours BEFORE INSERT OR UPDATE OF "startAt", "endAt", "pickupBranchId", "returnBranchId" ON public.reservations FOR EACH ROW EXECUTE FUNCTION public.guard_reservation_opening_hours();

CREATE TRIGGER guard_vehicle_service_record BEFORE INSERT OR DELETE OR UPDATE ON public.vehicle_service_records FOR EACH ROW EXECUTE FUNCTION public.guard_vehicle_service_record();

CREATE TRIGGER guard_vehicle_vin BEFORE INSERT OR UPDATE ON public.vehicles FOR EACH ROW EXECUTE FUNCTION public.guard_vehicle_vin();

CREATE TRIGGER prevent_branch_deactivation BEFORE UPDATE OF "isActive" ON public.branches FOR EACH ROW WHEN (((old."isActive" IS TRUE) AND (new."isActive" IS FALSE))) EXECUTE FUNCTION public.prevent_branch_deactivation_with_rentals();

CREATE TRIGGER protect_agreed_deposit BEFORE UPDATE OF "depositAmountSnapshot" ON public.reservations FOR EACH ROW EXECUTE FUNCTION public.protect_agreed_deposit();

CREATE TRIGGER protect_charge_source BEFORE UPDATE ON public.reservation_charges FOR EACH ROW EXECUTE FUNCTION public.protect_charge_source();

CREATE TRIGGER protect_reservation_number BEFORE UPDATE ON public.reservations FOR EACH ROW EXECUTE FUNCTION public.protect_reservation_number();

CREATE TRIGGER protect_reservation_terms BEFORE UPDATE ON public.reservations FOR EACH ROW EXECUTE FUNCTION public.protect_reservation_terms();

CREATE TRIGGER record_reservation_cancellation BEFORE INSERT OR UPDATE ON public.reservations FOR EACH ROW EXECUTE FUNCTION public.record_reservation_cancellation();

CREATE TRIGGER reject_processed_payment_deletion BEFORE DELETE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.reject_processed_payment_deletion();

CREATE TRIGGER sync_vehicle_branch BEFORE INSERT OR UPDATE OF "branchName", "branchId" ON public.vehicles FOR EACH ROW EXECUTE FUNCTION public.sync_vehicle_branch();

ALTER TABLE ONLY public.audit_logs
    ADD CONSTRAINT "audit_logs_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES public.users(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.auth_sessions
    ADD CONSTRAINT "auth_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.customer_profiles
    ADD CONSTRAINT "customer_profiles_driverLicenseVerifiedBy_fkey" FOREIGN KEY ("driverLicenseVerifiedBy") REFERENCES public.users(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.customer_profiles
    ADD CONSTRAINT "customer_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.reservation_charges
    ADD CONSTRAINT fk_charge_recorder FOREIGN KEY ("recordedBy") REFERENCES public.users(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.reservation_charges
    ADD CONSTRAINT fk_charge_reservation FOREIGN KEY ("reservationId") REFERENCES public.reservations(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.reservation_charges
    ADD CONSTRAINT fk_charge_voider FOREIGN KEY ("voidedBy") REFERENCES public.users(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.deposit_applications
    ADD CONSTRAINT fk_deposit_application_charge FOREIGN KEY ("chargeId") REFERENCES public.reservation_charges(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.deposit_applications
    ADD CONSTRAINT fk_deposit_application_payment FOREIGN KEY ("paymentId") REFERENCES public.payments(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.deposit_applications
    ADD CONSTRAINT fk_deposit_application_recorder FOREIGN KEY ("recordedBy") REFERENCES public.users(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.deposit_applications
    ADD CONSTRAINT fk_deposit_application_reservation FOREIGN KEY ("reservationId") REFERENCES public.reservations(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.deposit_applications
    ADD CONSTRAINT fk_deposit_application_voider FOREIGN KEY ("voidedBy") REFERENCES public.users(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT fk_reservations_customer_user FOREIGN KEY ("customerUserId") REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT fk_reservations_pickup_branch FOREIGN KEY ("pickupBranchId") REFERENCES public.branches(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT fk_reservations_return_branch FOREIGN KEY ("returnBranchId") REFERENCES public.branches(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.vehicle_service_records
    ADD CONSTRAINT fk_service_block FOREIGN KEY ("vehicleBlockId") REFERENCES public.vehicle_blocks(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.vehicle_service_records
    ADD CONSTRAINT fk_service_recorder FOREIGN KEY ("recordedBy") REFERENCES public.users(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.vehicle_service_records
    ADD CONSTRAINT fk_service_vehicle FOREIGN KEY ("vehicleId") REFERENCES public.vehicles(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.vehicle_events
    ADD CONSTRAINT fk_vehicle_events_actor FOREIGN KEY ("actorUserId") REFERENCES public.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.vehicle_images
    ADD CONSTRAINT fk_vehicle_image_vehicle FOREIGN KEY ("vehicleId") REFERENCES public.vehicles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.vehicles
    ADD CONSTRAINT fk_vehicles_branch_id FOREIGN KEY ("branchId") REFERENCES public.branches(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.vehicles
    ADD CONSTRAINT fk_vehicles_branch_name FOREIGN KEY ("branchName") REFERENCES public.branches(name) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE ONLY public.oauth_grants
    ADD CONSTRAINT "oauth_grants_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES public.oauth_clients("clientId") ON DELETE CASCADE;

ALTER TABLE ONLY public.oauth_grants
    ADD CONSTRAINT "oauth_grants_userId_fkey" FOREIGN KEY ("userId") REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT "payments_originalPaymentId_fkey" FOREIGN KEY ("originalPaymentId") REFERENCES public.payments(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT "payments_recordedBy_fkey" FOREIGN KEY ("recordedBy") REFERENCES public.users(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT "payments_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES public.reservations(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.reservation_idempotency
    ADD CONSTRAINT "reservation_idempotency_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES public.reservations(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.reservation_idempotency
    ADD CONSTRAINT "reservation_idempotency_userId_fkey" FOREIGN KEY ("userId") REFERENCES public.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.reservations
    ADD CONSTRAINT "reservations_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES public.vehicles(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.vehicle_blocks
    ADD CONSTRAINT "vehicle_blocks_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES public.vehicles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.vehicle_events
    ADD CONSTRAINT "vehicle_events_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES public.vehicles(id) ON DELETE CASCADE;
`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
DROP TABLE public.audit_logs, public.auth_sessions, public.branches, public.customer_profiles, public.deposit_applications, public.oauth_clients, public.oauth_grants, public.payments, public.reservation_charges, public.reservation_idempotency, public.reservations, public.users, public.vehicle_blocks, public.vehicle_events, public.vehicle_images, public.vehicle_service_records, public.vehicles CASCADE;
DROP FUNCTION IF EXISTS public.valid_branch_time_zone(zone character varying);
DROP FUNCTION IF EXISTS public.valid_branch_opening_hours(hours jsonb);
DROP FUNCTION IF EXISTS public.sync_vehicle_branch();
DROP FUNCTION IF EXISTS public.reject_processed_payment_deletion();
DROP FUNCTION IF EXISTS public.record_reservation_cancellation();
DROP FUNCTION IF EXISTS public.protect_reservation_terms();
DROP FUNCTION IF EXISTS public.protect_reservation_number();
DROP FUNCTION IF EXISTS public.protect_charge_source();
DROP FUNCTION IF EXISTS public.protect_agreed_deposit();
DROP FUNCTION IF EXISTS public.prevent_branch_deactivation_with_rentals();
DROP FUNCTION IF EXISTS public.next_reservation_number();
DROP FUNCTION IF EXISTS public.guard_vehicle_vin();
DROP FUNCTION IF EXISTS public.guard_vehicle_service_record();
DROP FUNCTION IF EXISTS public.guard_reservation_opening_hours();
DROP FUNCTION IF EXISTS public.guard_reservation_charge();
DROP FUNCTION IF EXISTS public.guard_rental_calendar();
DROP FUNCTION IF EXISTS public.guard_payment();
DROP FUNCTION IF EXISTS public.guard_itinerary_removal();
DROP FUNCTION IF EXISTS public.guard_deposit_application();
DROP FUNCTION IF EXISTS public.guard_customer_profile();
DROP FUNCTION IF EXISTS public.default_reservation_branches();
DROP FUNCTION IF EXISTS public.capture_driver_verification();
DROP FUNCTION IF EXISTS public.branch_open_at(branch_id uuid, at_time timestamp with time zone);
DROP EXTENSION IF EXISTS "uuid-ossp";
DROP EXTENSION IF EXISTS btree_gist;
`);
  }
}
