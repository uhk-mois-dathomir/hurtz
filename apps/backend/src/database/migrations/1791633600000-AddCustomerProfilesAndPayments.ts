import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCustomerProfilesAndPayments1791633600000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE customer_profiles (
        "userId" uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        phone varchar(32), "driverLicenseNumber" varchar(40),
        "driverLicenseVerifiedAt" timestamptz,
        "driverLicenseVerifiedBy" uuid REFERENCES users(id) ON DELETE RESTRICT,
        "updatedAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT chk_customer_phone CHECK (phone ~ '^\\+?[0-9][0-9 ()-]{5,30}[0-9]$'),
        CONSTRAINT chk_customer_license CHECK ("driverLicenseNumber" ~ '^[A-Z0-9][A-Z0-9 -]{3,38}[A-Z0-9]$'),
        CONSTRAINT chk_customer_verification CHECK (
          ("driverLicenseVerifiedAt" IS NULL) = ("driverLicenseVerifiedBy" IS NULL) AND
          ("driverLicenseVerifiedAt" IS NULL OR "driverLicenseNumber" IS NOT NULL)
        )
      );
      CREATE INDEX idx_customer_profiles_verifier ON customer_profiles ("driverLicenseVerifiedBy");
      CREATE FUNCTION guard_customer_profile() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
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
      CREATE TRIGGER guard_customer_profile BEFORE INSERT OR UPDATE ON customer_profiles
        FOR EACH ROW EXECUTE FUNCTION guard_customer_profile();
      CREATE TABLE payments (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "reservationId" uuid NOT NULL REFERENCES reservations(id) ON DELETE RESTRICT,
        kind varchar(16) NOT NULL CHECK (kind IN ('RENTAL', 'DEPOSIT', 'REFUND')),
        status varchar(16) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PAID', 'FAILED')),
        method varchar(20) NOT NULL CHECK (method IN ('CASH', 'BANK_TRANSFER', 'SIMULATED')),
        amount numeric(10,2) NOT NULL CONSTRAINT chk_payment_amount CHECK (amount > 0 AND amount <= 99999999.99),
        currency char(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
        "originalPaymentId" uuid REFERENCES payments(id) ON DELETE RESTRICT,
        "paidAt" timestamptz,
        "recordedBy" uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT chk_payment_paid_at CHECK ((status = 'PAID') = ("paidAt" IS NOT NULL)),
        CONSTRAINT chk_payment_original CHECK ((kind = 'REFUND') = ("originalPaymentId" IS NOT NULL)),
        CONSTRAINT chk_payment_not_self_refund CHECK ("originalPaymentId" IS NULL OR "originalPaymentId" <> id)
      );
      CREATE INDEX idx_payments_reservation_created ON payments ("reservationId", "createdAt");
      CREATE INDEX idx_payments_original ON payments ("originalPaymentId");
      CREATE INDEX idx_payments_recorder ON payments ("recordedBy");
      CREATE FUNCTION guard_payment() RETURNS trigger LANGUAGE plpgsql AS $$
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
      CREATE TRIGGER guard_payment BEFORE INSERT OR UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION guard_payment();
      CREATE FUNCTION reject_processed_payment_deletion() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF OLD.status <> 'PENDING' THEN
          RAISE EXCEPTION 'Processed payments cannot be deleted' USING ERRCODE = '23514', CONSTRAINT = 'payment_immutable';
        END IF;
        RETURN OLD;
      END $$;
      CREATE TRIGGER reject_processed_payment_deletion BEFORE DELETE ON payments
        FOR EACH ROW EXECUTE FUNCTION reject_processed_payment_deletion();
    `);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE payments; DROP FUNCTION guard_payment(); DROP FUNCTION IF EXISTS reject_processed_payment_deletion();
      DROP TABLE customer_profiles; DROP FUNCTION guard_customer_profile();`);
  }
}
