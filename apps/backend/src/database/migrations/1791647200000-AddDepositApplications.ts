import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDepositApplications1791647200000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE deposit_applications (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        "paymentId" uuid NOT NULL CONSTRAINT fk_deposit_application_payment REFERENCES payments(id) ON DELETE RESTRICT,
        "reservationId" uuid NOT NULL CONSTRAINT fk_deposit_application_reservation REFERENCES reservations(id) ON DELETE RESTRICT,
        "chargeId" uuid NOT NULL CONSTRAINT fk_deposit_application_charge REFERENCES reservation_charges(id) ON DELETE RESTRICT,
        amount numeric(10,2) NOT NULL CONSTRAINT chk_deposit_application_amount CHECK (amount > 0 AND amount <= 99999999.99),
        currency char(3) NOT NULL CONSTRAINT chk_deposit_application_currency CHECK (currency ~ '^[A-Z]{3}$'),
        "recordedBy" uuid NOT NULL CONSTRAINT fk_deposit_application_recorder REFERENCES users(id) ON DELETE RESTRICT,
        "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "voidedAt" timestamptz,
        "voidedBy" uuid CONSTRAINT fk_deposit_application_voider REFERENCES users(id) ON DELETE RESTRICT,
        CONSTRAINT chk_deposit_application_void CHECK (("voidedAt" IS NULL) = ("voidedBy" IS NULL))
      );
      CREATE INDEX idx_deposit_applications_payment ON deposit_applications ("paymentId");
      CREATE INDEX idx_deposit_applications_reservation ON deposit_applications ("reservationId", "createdAt");
      CREATE INDEX idx_deposit_applications_charge ON deposit_applications ("chargeId");
      CREATE INDEX idx_deposit_applications_recorder ON deposit_applications ("recordedBy");
      CREATE INDEX idx_deposit_applications_voider ON deposit_applications ("voidedBy");
      CREATE FUNCTION guard_deposit_application() RETURNS trigger LANGUAGE plpgsql AS $$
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
      CREATE TRIGGER guard_deposit_application BEFORE INSERT OR UPDATE OR DELETE ON deposit_applications
        FOR EACH ROW EXECUTE FUNCTION guard_deposit_application();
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
CREATE OR REPLACE FUNCTION guard_reservation_charge() RETURNS trigger LANGUAGE plpgsql AS $$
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
      END $$;`);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM deposit_applications) THEN RAISE EXCEPTION 'Cannot revert while deposit application history exists'; END IF;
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
      END $$;
CREATE OR REPLACE FUNCTION guard_reservation_charge() RETURNS trigger LANGUAGE plpgsql AS $$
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
      DROP TABLE deposit_applications; DROP FUNCTION guard_deposit_application();`);
  }
}
