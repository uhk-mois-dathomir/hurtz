import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ProtectEarlyPickupInterval1792627200000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
CREATE OR REPLACE FUNCTION public.guard_rental_calendar() RETURNS trigger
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
            AND b."startAt" < NEW."endAt" AND b."endAt" > LEAST(NEW."startAt", NEW."pickupAt")) THEN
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
            AND LEAST(r."startAt", r."pickupAt") < NEW."endAt" AND r."endAt" > NEW."startAt") THEN
            RAISE EXCEPTION 'Maintenance overlaps reservation'
              USING ERRCODE = '23P01', CONSTRAINT = 'rental_calendar_no_overlap';
          END IF;
        END IF;
        RETURN NEW;
      END $$;
ALTER TABLE reservations DROP CONSTRAINT reservations_no_overlap;
ALTER TABLE reservations ADD CONSTRAINT reservations_no_overlap EXCLUDE USING gist
  ("vehicleId" WITH =, tstzrange(LEAST("startAt", "pickupAt"), "endAt", '[)') WITH &&)
  WHERE (status = 'CONFIRMED');
DROP TRIGGER guard_reservation_calendar ON reservations;
CREATE TRIGGER guard_reservation_calendar BEFORE INSERT OR UPDATE OF "vehicleId", "startAt", "endAt", "pickupAt",  status, "pickupBranchId", "returnBranchId"
  ON reservations FOR EACH ROW EXECUTE FUNCTION public.guard_rental_calendar();
`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
CREATE OR REPLACE FUNCTION public.guard_rental_calendar() RETURNS trigger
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
ALTER TABLE reservations DROP CONSTRAINT reservations_no_overlap;
ALTER TABLE reservations ADD CONSTRAINT reservations_no_overlap EXCLUDE USING gist
  ("vehicleId" WITH =, tstzrange("startAt", "endAt", '[)') WITH &&)
  WHERE (status = 'CONFIRMED');
DROP TRIGGER guard_reservation_calendar ON reservations;
CREATE TRIGGER guard_reservation_calendar BEFORE INSERT OR UPDATE OF "vehicleId", "startAt", "endAt",  status, "pickupBranchId", "returnBranchId"
  ON reservations FOR EACH ROW EXECUTE FUNCTION public.guard_rental_calendar();
`);
  }
}
