import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddReservationAmendments1791680400000 implements MigrationInterface {
  name = 'AddReservationAmendments1791680400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE reservation_amendments (
        id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
        "reservationId" uuid NOT NULL CONSTRAINT fk_amendment_reservation REFERENCES reservations(id) ON DELETE RESTRICT,
        "customerUserId" uuid NOT NULL CONSTRAINT fk_amendment_customer REFERENCES users(id) ON DELETE RESTRICT,
        "previousStartAt" timestamptz NOT NULL, "previousEndAt" timestamptz NOT NULL,
        "startAt" timestamptz NOT NULL, "endAt" timestamptz NOT NULL,
        "previousRentalDays" integer NOT NULL, "rentalDays" integer NOT NULL,
        "previousTotalPrice" numeric(10,2) NOT NULL, "totalPrice" numeric(10,2) NOT NULL,
        fingerprint varchar(64) NOT NULL, source varchar(10) NOT NULL,
        "transactionId" text NOT NULL DEFAULT txid_current()::text,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT chk_amendment_dates CHECK ("previousEndAt" > "previousStartAt" AND "endAt" > "startAt"),
        CONSTRAINT chk_amendment_prices CHECK ("previousTotalPrice" >= 0 AND "totalPrice" >= 0 AND "previousRentalDays" > 0 AND "rentalDays" > 0),
        CONSTRAINT chk_amendment_fingerprint CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
        CONSTRAINT chk_amendment_source CHECK (source IN ('REST','MCP'))
      );
      CREATE INDEX idx_amendments_reservation ON reservation_amendments ("reservationId");
      CREATE INDEX idx_amendments_customer ON reservation_amendments ("customerUserId");
      CREATE FUNCTION guard_reservation_amendment() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF TG_OP <> 'INSERT' THEN
          RAISE EXCEPTION 'Reservation amendments are immutable' USING ERRCODE = '23514', CONSTRAINT = 'amendment_immutable';
        END IF;
        IF NEW."transactionId" <> txid_current()::text OR NOT EXISTS (
          SELECT 1 FROM reservations r JOIN users u ON u.id = r."customerUserId"
          WHERE r.id = NEW."reservationId" AND r."customerUserId" = NEW."customerUserId"
            AND r.status = 'CONFIRMED' AND u.role = 'CUSTOMER' AND u."isActive"
            AND r."startAt" = NEW."previousStartAt" AND r."endAt" = NEW."previousEndAt"
            AND r."rentalDays" = NEW."previousRentalDays" AND r."totalPrice" = NEW."previousTotalPrice"
        ) THEN
          RAISE EXCEPTION 'Amendment must match the current customer reservation' USING ERRCODE = '23514', CONSTRAINT = 'amendment_current_reservation';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER guard_reservation_amendment BEFORE INSERT OR UPDATE OR DELETE ON reservation_amendments
        FOR EACH ROW EXECUTE FUNCTION guard_reservation_amendment();
    `);
    await queryRunner.query(`CREATE OR REPLACE FUNCTION public.protect_reservation_terms() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN
  IF ROW(NEW."dailyRateSnapshot", NEW.currency, NEW."vehicleSnapshot", NEW."pickupBranchId", NEW."returnBranchId",
    NEW."pickupBranchNameSnapshot", NEW."returnBranchNameSnapshot", NEW."includedKmSnapshot",
    NEW."extraKmRateSnapshot", NEW."lateReturnHourlyRateSnapshot") IS DISTINCT FROM
    ROW(OLD."dailyRateSnapshot", OLD.currency, OLD."vehicleSnapshot", OLD."pickupBranchId", OLD."returnBranchId",
    OLD."pickupBranchNameSnapshot", OLD."returnBranchNameSnapshot", OLD."includedKmSnapshot",
    OLD."extraKmRateSnapshot", OLD."lateReturnHourlyRateSnapshot") THEN
    RAISE EXCEPTION 'Agreed reservation rates, branches and mileage are immutable'
      USING ERRCODE = '23514', CONSTRAINT = 'reservation_terms_immutable';
  END IF;
  IF ROW(NEW."rentalDays", NEW."totalPrice") IS DISTINCT FROM ROW(OLD."rentalDays", OLD."totalPrice") AND
    NOT EXISTS (SELECT 1 FROM reservation_amendments a
      WHERE a."reservationId" = OLD.id AND a."customerUserId" = OLD."customerUserId"
        AND a."transactionId" = txid_current()::text
        AND a."previousStartAt" = OLD."startAt" AND a."previousEndAt" = OLD."endAt"
        AND a."previousRentalDays" = OLD."rentalDays" AND a."previousTotalPrice" = OLD."totalPrice"
        AND a."startAt" = NEW."startAt" AND a."endAt" = NEW."endAt"
        AND a."rentalDays" = NEW."rentalDays" AND a."totalPrice" = NEW."totalPrice"
        AND OLD.status = 'CONFIRMED' AND NEW.status = 'CONFIRMED'
        AND NEW."totalPrice" = round(OLD."dailyRateSnapshot" * NEW."rentalDays", 2)) THEN
    RAISE EXCEPTION 'Reservation price changes require an amendment in the same transaction'
      USING ERRCODE = '23514', CONSTRAINT = 'reservation_terms_immutable';
  END IF;
  RETURN NEW;
END $$;`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE OR REPLACE FUNCTION public.protect_reservation_terms() RETURNS trigger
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
      END $$;`);
    await queryRunner.query('DROP TABLE reservation_amendments');
    await queryRunner.query('DROP FUNCTION guard_reservation_amendment()');
  }
}
