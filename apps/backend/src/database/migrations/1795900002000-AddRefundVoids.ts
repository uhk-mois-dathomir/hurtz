import type { MigrationInterface, QueryRunner } from 'typeorm';
export class AddRefundVoids1795900002000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE payment_voids (
      "refundPaymentId" uuid CONSTRAINT pk_payment_voids PRIMARY KEY,
      "recordedBy" uuid NOT NULL,
      "createdAt" timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT fk_payment_void_refund FOREIGN KEY ("refundPaymentId") REFERENCES payments(id) ON DELETE RESTRICT,
      CONSTRAINT fk_payment_void_actor FOREIGN KEY ("recordedBy") REFERENCES users(id) ON DELETE RESTRICT
    )`);
    await runner.query(`CREATE INDEX idx_payment_voids_actor ON payment_voids ("recordedBy")`);
    await runner.query(`CREATE OR REPLACE FUNCTION public.guard_payment() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF NEW.kind = 'REFUND' THEN
    SELECT id, kind, status, "reservationId", currency, amount INTO original
      FROM public.payments WHERE id = NEW."originalPaymentId" FOR UPDATE;
    IF original.id IS NULL OR original.kind <> 'RENTAL' OR original.status <> 'PAID'
      OR original."reservationId" <> NEW."reservationId" OR original.currency <> NEW.currency THEN
      RAISE EXCEPTION 'Invalid refund source'
        USING ERRCODE = '23514', CONSTRAINT = 'payment_refund_limit';
    END IF;
    IF NEW.status = 'PAID' THEN
      SELECT COALESCE(sum(amount), 0) INTO refunded FROM public.payments
        WHERE "originalPaymentId" = original.id AND status = 'PAID' AND id <> NEW.id
          AND NOT EXISTS (SELECT 1 FROM public.payment_voids v WHERE v."refundPaymentId" = payments.id);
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
          AND refund.status = 'PAID' AND NOT EXISTS (SELECT 1 FROM public.payment_voids v WHERE v."refundPaymentId" = refund.id);
      IF collected + NEW.amount > booking_total THEN
        RAISE EXCEPTION 'Rental payments exceed reservation price'
          USING ERRCODE = '23514', CONSTRAINT = 'payment_rental_limit';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;`);
    await runner.query(`CREATE FUNCTION public.guard_refund_void() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE booking_id uuid; target record; total numeric; collected numeric;
BEGIN
  SELECT "reservationId" INTO booking_id FROM public.payments WHERE id=NEW."refundPaymentId";
  SELECT "totalPrice" INTO total FROM public.reservations WHERE id=booking_id FOR UPDATE;
  SELECT * INTO target FROM public.payments WHERE id=NEW."refundPaymentId" FOR UPDATE;
  IF target.id IS NULL OR target.kind <> 'REFUND' OR target.status <> 'PAID' THEN
    RAISE EXCEPTION 'Only a paid refund can be voided' USING ERRCODE='23514',CONSTRAINT='refund_void_source';
  END IF;
  SELECT COALESCE(SUM(CASE WHEN p.kind='RENTAL' THEN p.amount ELSE -p.amount END),0) INTO collected
    FROM public.payments p WHERE p."reservationId"=booking_id AND p.status='PAID'
    AND NOT EXISTS (SELECT 1 FROM public.payment_voids v WHERE v."refundPaymentId"=p.id);
  IF NOT EXISTS (SELECT 1 FROM public.payment_voids v WHERE v."refundPaymentId"=NEW."refundPaymentId") AND collected+target.amount > total THEN
    RAISE EXCEPTION 'Refund already compensated' USING ERRCODE='23514',CONSTRAINT='refund_void_total';
  END IF;
  NEW."createdAt" := clock_timestamp();
  RETURN NEW;
END $$`);
    await runner.query(
      `CREATE TRIGGER guard_refund_void BEFORE INSERT ON payment_voids FOR EACH ROW EXECUTE FUNCTION guard_refund_void()`,
    );
    await runner.query(
      `CREATE FUNCTION reject_refund_void_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Refund corrections are immutable' USING ERRCODE='23514',CONSTRAINT='refund_void_immutable'; END $$`,
    );
    await runner.query(
      `CREATE TRIGGER reject_refund_void_mutation BEFORE UPDATE OR DELETE ON payment_voids FOR EACH ROW EXECUTE FUNCTION reject_refund_void_mutation()`,
    );
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM payment_voids) THEN RAISE EXCEPTION 'Cannot roll back recorded refund corrections'; END IF; END $$`,
    );
    await runner.query(`CREATE OR REPLACE FUNCTION public.guard_payment() RETURNS trigger LANGUAGE plpgsql AS $$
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
  IF NEW.kind = 'REFUND' THEN
    SELECT id, kind, status, "reservationId", currency, amount INTO original
      FROM public.payments WHERE id = NEW."originalPaymentId" FOR UPDATE;
    IF original.id IS NULL OR original.kind <> 'RENTAL' OR original.status <> 'PAID'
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
END $$;`);
    await runner.query(`DROP TABLE payment_voids`);
    await runner.query(`DROP FUNCTION guard_refund_void()`);
    await runner.query(`DROP FUNCTION reject_refund_void_mutation()`);
  }
}
