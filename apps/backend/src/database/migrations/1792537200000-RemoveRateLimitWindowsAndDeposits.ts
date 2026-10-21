import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Remove persistent rate-limit state and all legacy security-deposit payments. */
export class RemoveRateLimitWindowsAndDeposits1792537200000 implements MigrationInterface {
  name = 'RemoveRateLimitWindowsAndDeposits1792537200000';

  async up(runner: QueryRunner): Promise<void> {
    await runner.query('DROP TABLE IF EXISTS public.rate_limit_windows');
    // Refunds for old deposits reference the original payment, so delete them first.
    await runner.query(`DELETE FROM public.payments WHERE "originalPaymentId" IN (
      SELECT id FROM public.payments WHERE kind = 'DEPOSIT')`);
    await runner.query(`DELETE FROM public.payments WHERE kind = 'DEPOSIT'`);
    await runner.query(`ALTER TABLE public.payments DROP CONSTRAINT IF EXISTS payments_kind_check`);
    await runner.query(
      `ALTER TABLE public.payments ADD CONSTRAINT payments_kind_check CHECK (kind IN ('RENTAL','REFUND'))`,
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
  }

  down(): Promise<void> {
    return Promise.reject(
      new Error('Removal of deposit history is irreversible; restore a database backup.'),
    );
  }
}
