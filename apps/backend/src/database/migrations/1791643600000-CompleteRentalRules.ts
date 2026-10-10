import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CompleteRentalRules1791643600000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE reservations ADD COLUMN "cancelledAt" timestamptz, ADD COLUMN "cancellationReason" varchar(500);
      -- Earlier reservations lack a reliable cancellation timestamp; preserve a best-effort historical value.
      UPDATE reservations r SET "cancelledAt" = COALESCE((SELECT max(a."createdAt") FROM audit_logs a
        WHERE a."entityId" = r.id::text AND a.action = 'cancel_reservation'), r."createdAt") WHERE status = 'CANCELLED';
      ALTER TABLE reservations ADD CONSTRAINT chk_reservations_cancellation CHECK (
        (status = 'CANCELLED') = ("cancelledAt" IS NOT NULL) AND
        ("cancellationReason" IS NULL OR (status = 'CANCELLED' AND length(btrim("cancellationReason")) > 0)));
      CREATE FUNCTION record_reservation_cancellation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF NEW.status = 'CANCELLED' AND NEW."cancelledAt" IS NULL THEN NEW."cancelledAt" := clock_timestamp(); END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER record_reservation_cancellation BEFORE INSERT OR UPDATE ON reservations
        FOR EACH ROW EXECUTE FUNCTION record_reservation_cancellation();
      CREATE FUNCTION guard_itinerary_removal() RETURNS trigger LANGUAGE plpgsql AS $$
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
      CREATE TRIGGER guard_itinerary_removal BEFORE UPDATE OF status ON reservations
        FOR EACH ROW EXECUTE FUNCTION guard_itinerary_removal();
      CREATE OR REPLACE FUNCTION guard_rental_calendar() RETURNS trigger LANGUAGE plpgsql AS $$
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
CREATE OR REPLACE FUNCTION default_reservation_branches() RETURNS trigger LANGUAGE plpgsql AS $$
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
      END $$;`);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE OR REPLACE FUNCTION guard_rental_calendar() RETURNS trigger LANGUAGE plpgsql AS $$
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
            (SELECT r."returnBranchId" FROM reservations r WHERE r."vehicleId" = NEW."vehicleId" AND r.status = 'CONFIRMED' AND r.id <> NEW.id
              AND r."endAt" <= NEW."startAt" ORDER BY r."endAt" DESC LIMIT 1) <> NEW."pickupBranchId" OR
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
CREATE OR REPLACE FUNCTION default_reservation_branches() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE vehicle_branch uuid;
      BEGIN
        SELECT "branchId" INTO vehicle_branch FROM vehicles WHERE id = NEW."vehicleId" FOR UPDATE;
        NEW."pickupBranchId" := COALESCE(NEW."pickupBranchId", vehicle_branch);
        NEW."returnBranchId" := COALESCE(NEW."returnBranchId", NEW."pickupBranchId");
        IF NEW."pickupBranchNameSnapshot" IS NULL THEN
          SELECT name INTO NEW."pickupBranchNameSnapshot" FROM branches WHERE id = NEW."pickupBranchId";
        END IF;
        IF NEW."returnBranchNameSnapshot" IS NULL THEN
          SELECT name INTO NEW."returnBranchNameSnapshot" FROM branches WHERE id = NEW."returnBranchId";
        END IF;
        RETURN NEW;
      END $$;
      DROP TRIGGER guard_itinerary_removal ON reservations; DROP FUNCTION guard_itinerary_removal();
      DROP TRIGGER record_reservation_cancellation ON reservations; DROP FUNCTION record_reservation_cancellation();
      ALTER TABLE reservations DROP CONSTRAINT chk_reservations_cancellation, DROP COLUMN "cancelledAt", DROP COLUMN "cancellationReason";
`);
  }
}
