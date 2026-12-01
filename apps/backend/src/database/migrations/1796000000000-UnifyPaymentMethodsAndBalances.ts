import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * - A simulated gateway payment is a card payment: the simulation is how the card
 *   flow is demonstrated, not a separate payment method.
 * - Reservations remember the price agreed at booking so billing can show how a
 *   later change of dates moved the price.
 * - One SQL definition of the net rental amount paid, shared by every query that
 *   needs a reservation's balance.
 */
export class UnifyPaymentMethodsAndBalances1796000000000 implements MigrationInterface {
  name = 'UnifyPaymentMethodsAndBalances1796000000000';

  async up(runner: QueryRunner): Promise<void> {
    await runner.query('ALTER TABLE public.payments DROP CONSTRAINT payments_method_check');
    // Processed payments are immutable by trigger; this relabel keeps every amount and status.
    await runner.query('ALTER TABLE public.payments DISABLE TRIGGER guard_payment');
    await runner.query(`UPDATE public.payments SET method = 'CARD' WHERE method = 'SIMULATED'`);
    await runner.query('ALTER TABLE public.payments ENABLE TRIGGER guard_payment');
    await runner.query(
      `ALTER TABLE public.payments ADD CONSTRAINT payments_method_check CHECK ("method" IN ('CASH','BANK_TRANSFER','CARD'))`,
    );

    await runner.query(
      'ALTER TABLE public.reservations ADD COLUMN "bookedTotalPrice" numeric(10,2)',
    );
    // The first recorded date change still knows the price the customer originally accepted.
    await runner.query('ALTER TABLE public.reservations DISABLE TRIGGER USER');
    await runner.query(`UPDATE public.reservations reservation SET "bookedTotalPrice" = COALESCE(
      (SELECT (audit.metadata->>'previousTotalPrice')::numeric FROM public.audit_logs audit
        WHERE audit."entityType" = 'reservation' AND audit."entityId" = reservation.id::text
          AND audit.action = 'change_reservation' AND audit.metadata ? 'previousTotalPrice'
        ORDER BY audit."createdAt" ASC LIMIT 1),
      reservation."totalPrice")`);
    await runner.query('ALTER TABLE public.reservations ENABLE TRIGGER USER');
    await runner.query(
      'ALTER TABLE public.reservations ALTER COLUMN "bookedTotalPrice" SET NOT NULL',
    );
    await runner.query(
      `ALTER TABLE public.reservations ADD CONSTRAINT chk_reservations_booked_total_price CHECK ("bookedTotalPrice" >= (0)::numeric)`,
    );
    // Every insert path (application, seeds, fixtures) starts from the price it books.
    await runner.query(`CREATE FUNCTION public.default_booked_total_price() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW."bookedTotalPrice" := COALESCE(NEW."bookedTotalPrice", NEW."totalPrice");
  RETURN NEW;
END $$`);
    await runner.query(`CREATE TRIGGER default_booked_total_price
BEFORE INSERT ON public.reservations
FOR EACH ROW EXECUTE FUNCTION public.default_booked_total_price()`);
    await runner.query(`CREATE FUNCTION public.protect_booked_total_price() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."bookedTotalPrice" IS DISTINCT FROM OLD."bookedTotalPrice" THEN
    RAISE EXCEPTION 'The price agreed at booking is immutable'
      USING ERRCODE = '23514', CONSTRAINT = 'reservation_terms_immutable';
  END IF;
  RETURN NEW;
END $$`);
    await runner.query(`CREATE TRIGGER protect_booked_total_price
BEFORE UPDATE OF "bookedTotalPrice" ON public.reservations
FOR EACH ROW EXECUTE FUNCTION public.protect_booked_total_price()`);

    // Mirrors the guard_payment balance rule: paid rental payments minus their
    // paid refunds, ignoring refunds that were voided afterwards.
    await runner.query(`CREATE FUNCTION public.reservation_rental_paid(booking_id uuid) RETURNS numeric
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(SUM(CASE
    WHEN payment.kind = 'RENTAL' THEN payment.amount
    WHEN payment.kind = 'REFUND' AND original.kind = 'RENTAL' THEN -payment.amount
    ELSE 0 END), 0)
  FROM public.payments payment
  LEFT JOIN public.payments original ON original.id = payment."originalPaymentId"
  WHERE payment."reservationId" = booking_id
    AND payment.status = 'PAID'
    AND NOT EXISTS (
      SELECT 1 FROM public.payment_voids void WHERE void."refundPaymentId" = payment.id)
$$`);
    await runner.query(
      'CREATE INDEX idx_payments_reservation_status ON public.payments ("reservationId", status)',
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP INDEX public.idx_payments_reservation_status');
    await runner.query('DROP FUNCTION public.reservation_rental_paid(uuid)');
    await runner.query('DROP TRIGGER protect_booked_total_price ON public.reservations');
    await runner.query('DROP FUNCTION public.protect_booked_total_price()');
    await runner.query('DROP TRIGGER default_booked_total_price ON public.reservations');
    await runner.query('DROP FUNCTION public.default_booked_total_price()');
    await runner.query(
      'ALTER TABLE public.reservations DROP CONSTRAINT chk_reservations_booked_total_price',
    );
    await runner.query('ALTER TABLE public.reservations DROP COLUMN "bookedTotalPrice"');

    await runner.query('ALTER TABLE public.payments DROP CONSTRAINT payments_method_check');
    await runner.query('ALTER TABLE public.payments DISABLE TRIGGER guard_payment');
    await runner.query(`UPDATE public.payments SET method = 'SIMULATED' WHERE method = 'CARD'`);
    await runner.query('ALTER TABLE public.payments ENABLE TRIGGER guard_payment');
    await runner.query(
      `ALTER TABLE public.payments ADD CONSTRAINT payments_method_check CHECK ("method" IN ('CASH','BANK_TRANSFER','SIMULATED'))`,
    );
  }
}
