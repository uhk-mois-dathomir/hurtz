import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRentalBillingAndServiceHistory1791640000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE vehicles ADD COLUMN "depositAmount" numeric(10,2) NOT NULL DEFAULT 0,
        ADD CONSTRAINT chk_vehicles_deposit CHECK ("depositAmount" >= 0 AND "depositAmount" <= 99999999.99);
      ALTER TABLE reservations ADD COLUMN "depositAmountSnapshot" numeric(10,2) NOT NULL DEFAULT 0,
        ADD CONSTRAINT chk_reservations_deposit CHECK ("depositAmountSnapshot" >= 0 AND "depositAmountSnapshot" <= 99999999.99);
      -- Legacy bookings had no agreed amount. Preserve their currently held deposits as a migration baseline.
      UPDATE reservations r SET "depositAmountSnapshot" = GREATEST(0,
        COALESCE((SELECT sum(p.amount) FROM payments p WHERE p."reservationId" = r.id AND p.kind = 'DEPOSIT' AND p.status = 'PAID'), 0) -
        COALESCE((SELECT sum(refund.amount) FROM payments refund JOIN payments parent ON parent.id = refund."originalPaymentId"
          WHERE parent."reservationId" = r.id AND parent.kind = 'DEPOSIT' AND refund.status = 'PAID'), 0));
      CREATE FUNCTION protect_agreed_deposit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF NEW."depositAmountSnapshot" IS DISTINCT FROM OLD."depositAmountSnapshot" THEN
          RAISE EXCEPTION 'Agreed deposit is immutable' USING ERRCODE = '23514', CONSTRAINT = 'deposit_snapshot_immutable';
        END IF; RETURN NEW;
      END $$;
      CREATE TRIGGER protect_agreed_deposit BEFORE UPDATE OF "depositAmountSnapshot" ON reservations
        FOR EACH ROW EXECUTE FUNCTION protect_agreed_deposit();

      ALTER TABLE customer_profiles ADD COLUMN "driverLicenseValidUntil" date,
        ADD COLUMN "driverLicenseCategories" varchar(4)[] NOT NULL DEFAULT '{}'::varchar[];
      UPDATE customer_profiles SET "driverLicenseVerifiedAt" = NULL, "driverLicenseVerifiedBy" = NULL
        WHERE "driverLicenseVerifiedAt" IS NOT NULL;
      ALTER TABLE customer_profiles
        ADD CONSTRAINT chk_license_categories CHECK ("driverLicenseCategories" <@ ARRAY['AM','A1','A2','A','B1','B','BE','C1','C1E','C','CE','D1','D1E','D','DE','T']::varchar[] AND array_position("driverLicenseCategories", NULL) IS NULL),
        ADD CONSTRAINT chk_license_details CHECK ("driverLicenseNumber" IS NOT NULL OR ("driverLicenseValidUntil" IS NULL AND cardinality("driverLicenseCategories") = 0)),
        ADD CONSTRAINT chk_verified_license_details CHECK ("driverLicenseVerifiedAt" IS NULL OR ("driverLicenseValidUntil" IS NOT NULL AND cardinality("driverLicenseCategories") > 0));

      CREATE TABLE reservation_charges (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "reservationId" uuid NOT NULL CONSTRAINT fk_charge_reservation REFERENCES reservations(id) ON DELETE RESTRICT,
        kind varchar(20) NOT NULL CONSTRAINT chk_charge_kind CHECK (kind IN ('LATE_RETURN','FUEL','DAMAGE','ACCESSORY','OTHER')),
        description varchar(500) NOT NULL CONSTRAINT chk_charge_description CHECK (length(btrim(description)) > 0),
        amount numeric(10,2) NOT NULL CONSTRAINT chk_charge_amount CHECK (amount > 0 AND amount <= 99999999.99),
        currency char(3) NOT NULL CONSTRAINT chk_charge_currency CHECK (currency ~ '^[A-Z]{3}$'),
        "recordedBy" uuid NOT NULL CONSTRAINT fk_charge_recorder REFERENCES users(id) ON DELETE RESTRICT,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "voidedAt" timestamptz, "voidedBy" uuid CONSTRAINT fk_charge_voider REFERENCES users(id) ON DELETE RESTRICT,
        CONSTRAINT chk_charge_void CHECK (("voidedAt" IS NULL) = ("voidedBy" IS NULL))
      );
      CREATE INDEX idx_reservation_charges_booking_created ON reservation_charges ("reservationId", "createdAt");
      CREATE INDEX idx_reservation_charges_recorder ON reservation_charges ("recordedBy");
      CREATE INDEX idx_reservation_charges_voider ON reservation_charges ("voidedBy");
      CREATE FUNCTION guard_reservation_charge() RETURNS trigger LANGUAGE plpgsql AS $$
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
        IF paid > billed THEN
          RAISE EXCEPTION 'Refund collected amounts before voiding a charge' USING ERRCODE = '23514', CONSTRAINT = 'charge_paid_limit';
        END IF; RETURN NEW;
      END $$;
      CREATE TRIGGER guard_reservation_charge BEFORE INSERT OR UPDATE OR DELETE ON reservation_charges
        FOR EACH ROW EXECUTE FUNCTION guard_reservation_charge();

      CREATE TABLE vehicle_service_records (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "vehicleId" uuid NOT NULL CONSTRAINT fk_service_vehicle REFERENCES vehicles(id) ON DELETE RESTRICT,
        "vehicleBlockId" uuid CONSTRAINT fk_service_block REFERENCES vehicle_blocks(id) ON DELETE SET NULL,
        "completedAt" timestamptz NOT NULL,
        result varchar(2000) NOT NULL CONSTRAINT chk_service_result CHECK (length(btrim(result)) > 0),
        provider varchar(120),
        cost numeric(10,2) NOT NULL CONSTRAINT chk_service_cost CHECK (cost >= 0 AND cost <= 99999999.99),
        currency char(3) NOT NULL CONSTRAINT chk_service_currency CHECK (currency ~ '^[A-Z]{3}$'),
        "odometerKm" integer NOT NULL CONSTRAINT chk_service_odometer CHECK ("odometerKm" >= 0),
        "recordedBy" uuid NOT NULL CONSTRAINT fk_service_recorder REFERENCES users(id) ON DELETE RESTRICT,
        "createdAt" timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX idx_service_records_vehicle_completed ON vehicle_service_records ("vehicleId", "completedAt");
      CREATE UNIQUE INDEX idx_service_records_block ON vehicle_service_records ("vehicleBlockId") WHERE "vehicleBlockId" IS NOT NULL;
      CREATE INDEX idx_service_records_recorder ON vehicle_service_records ("recordedBy");
      CREATE FUNCTION guard_vehicle_service_record() RETURNS trigger LANGUAGE plpgsql AS $$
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
      CREATE TRIGGER guard_vehicle_service_record BEFORE INSERT OR UPDATE OR DELETE ON vehicle_service_records
        FOR EACH ROW EXECUTE FUNCTION guard_vehicle_service_record();
CREATE OR REPLACE FUNCTION guard_customer_profile() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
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
CREATE OR REPLACE FUNCTION guard_payment() RETURNS trigger LANGUAGE plpgsql AS $$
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
            IF collected + NEW.amount > booking_total THEN
              RAISE EXCEPTION 'Rental payments exceed reservation price' USING ERRCODE = '23514', CONSTRAINT = 'payment_rental_limit';
            END IF;
          END IF;
        END IF;
        RETURN NEW;
      END $$;`);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE OR REPLACE FUNCTION guard_payment() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE booking_currency char(3); booking_total numeric; booking_status varchar;
        original record; refunded numeric; collected numeric;
      BEGIN
        -- Serialize settlement and refund totals, including direct SQL writes.
        SELECT currency, "totalPrice", status INTO booking_currency, booking_total, booking_status
          FROM reservations WHERE id = NEW."reservationId" FOR UPDATE;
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
            IF refunded + NEW.amount > original.amount THEN
              RAISE EXCEPTION 'Refund exceeds paid amount' USING ERRCODE = '23514', CONSTRAINT = 'payment_refund_limit';
            END IF;
          END IF;
        ELSE
          IF NEW.status = 'PAID' AND booking_status IN ('CANCELLED', 'NO_SHOW') THEN
            RAISE EXCEPTION 'Reservation is closed' USING ERRCODE = '23514', CONSTRAINT = 'payment_rental_limit';
          END IF;
          IF NEW.kind = 'RENTAL' AND NEW.status = 'PAID' THEN
            SELECT COALESCE(sum(p.amount), 0) INTO collected FROM payments p
              WHERE p."reservationId" = NEW."reservationId" AND p.kind = 'RENTAL' AND p.status = 'PAID' AND p.id <> NEW.id;
            SELECT collected - COALESCE(sum(refund.amount), 0) INTO collected FROM payments refund
              JOIN payments parent ON parent.id = refund."originalPaymentId"
              WHERE parent."reservationId" = NEW."reservationId" AND parent.kind = 'RENTAL' AND refund.status = 'PAID';
            IF collected + NEW.amount > booking_total THEN
              RAISE EXCEPTION 'Rental payments exceed reservation price' USING ERRCODE = '23514', CONSTRAINT = 'payment_rental_limit';
            END IF;
          END IF;
        END IF;
        RETURN NEW;
      END $$;
CREATE OR REPLACE FUNCTION guard_customer_profile() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM users WHERE id = NEW."userId" AND role = 'CUSTOMER') THEN
          RAISE EXCEPTION 'Profile owner must be a customer' USING ERRCODE = '23514';
        END IF;
        IF TG_OP = 'UPDATE' THEN
          IF NEW."driverLicenseNumber" IS DISTINCT FROM OLD."driverLicenseNumber" THEN
            NEW."driverLicenseVerifiedAt" := NULL; NEW."driverLicenseVerifiedBy" := NULL;
          END IF;
        END IF;
        IF NEW."driverLicenseVerifiedBy" IS NOT NULL THEN
          IF TG_OP = 'INSERT' OR NEW."driverLicenseVerifiedBy" IS DISTINCT FROM OLD."driverLicenseVerifiedBy"
            OR NEW."driverLicenseVerifiedAt" IS DISTINCT FROM OLD."driverLicenseVerifiedAt" THEN
            IF NOT EXISTS (SELECT 1 FROM users WHERE id = NEW."driverLicenseVerifiedBy" AND role = 'ADMIN' AND "isActive") THEN
              RAISE EXCEPTION 'Verifier must be an active administrator' USING ERRCODE = '23514';
            END IF;
          END IF;
        END IF;
        RETURN NEW;
      END $$;

      DROP TABLE vehicle_service_records; DROP FUNCTION guard_vehicle_service_record();
      DROP TABLE reservation_charges; DROP FUNCTION guard_reservation_charge();
      ALTER TABLE customer_profiles DROP CONSTRAINT chk_license_categories, DROP CONSTRAINT chk_license_details,
        DROP CONSTRAINT chk_verified_license_details, DROP COLUMN "driverLicenseValidUntil", DROP COLUMN "driverLicenseCategories";
      DROP TRIGGER protect_agreed_deposit ON reservations; DROP FUNCTION protect_agreed_deposit();
      ALTER TABLE reservations DROP COLUMN "depositAmountSnapshot";
      ALTER TABLE vehicles DROP COLUMN "depositAmount";
`);
  }
}
