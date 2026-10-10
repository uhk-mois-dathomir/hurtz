import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddBirthDateReservationNumbersAndOpeningHours1791665200000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE customer_profiles ADD COLUMN "dateOfBirth" date,
        ADD CONSTRAINT chk_customer_birth_date CHECK ("dateOfBirth" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date);
      CREATE SEQUENCE reservation_number_seq START WITH 100000;
      ALTER TABLE reservations ADD COLUMN "reservationNumber" varchar(32) NOT NULL
        DEFAULT 'HZ-' || nextval('reservation_number_seq'::regclass)::text;
      ALTER SEQUENCE reservation_number_seq OWNED BY reservations."reservationNumber";
      CREATE UNIQUE INDEX idx_reservations_number ON reservations ("reservationNumber");
      ALTER TABLE reservations ADD CONSTRAINT chk_reservation_number CHECK ("reservationNumber" ~ '^HZ-[0-9]+$');
      CREATE FUNCTION protect_reservation_number() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF NEW."reservationNumber" IS DISTINCT FROM OLD."reservationNumber" THEN
          RAISE EXCEPTION 'Reservation number is immutable' USING ERRCODE = '23514', CONSTRAINT = 'reservation_number_immutable';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER protect_reservation_number BEFORE UPDATE ON reservations
        FOR EACH ROW EXECUTE FUNCTION protect_reservation_number();

      CREATE FUNCTION valid_branch_opening_hours(hours jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $$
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
      END $$;
      CREATE FUNCTION valid_branch_time_zone(zone varchar) RETURNS boolean LANGUAGE sql STABLE AS $$
        SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = zone)
      $$;
      ALTER TABLE branches ADD COLUMN "openingHours" jsonb,
        ADD COLUMN "timeZone" varchar(80) NOT NULL DEFAULT 'Europe/Prague',
        ADD CONSTRAINT chk_branch_opening_hours CHECK (valid_branch_opening_hours("openingHours")),
        ADD CONSTRAINT chk_branch_time_zone CHECK (valid_branch_time_zone("timeZone"));
      CREATE FUNCTION branch_open_at(branch_id uuid, at_time timestamptz) RETURNS boolean LANGUAGE plpgsql AS $$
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
      CREATE FUNCTION guard_reservation_opening_hours() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF NEW.status = 'CONFIRMED' AND
          (NOT branch_open_at(NEW."pickupBranchId", NEW."startAt") OR NOT branch_open_at(NEW."returnBranchId", NEW."endAt")) THEN
          RAISE EXCEPTION 'Branch is closed at the selected handover time'
            USING ERRCODE = '23514', CONSTRAINT = 'reservation_branch_open';
        END IF;
        RETURN NEW;
      END $$;
      -- Runs after default_reservation_branches, which populates missing branch IDs.
      CREATE TRIGGER guard_reservation_opening_hours BEFORE INSERT OR UPDATE OF "startAt", "endAt", "pickupBranchId", "returnBranchId"
        ON reservations FOR EACH ROW EXECUTE FUNCTION guard_reservation_opening_hours();
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP TRIGGER guard_reservation_opening_hours ON reservations;
      DROP FUNCTION guard_reservation_opening_hours();
      DROP FUNCTION branch_open_at(uuid, timestamptz);
      ALTER TABLE branches DROP CONSTRAINT chk_branch_opening_hours, DROP CONSTRAINT chk_branch_time_zone,
        DROP COLUMN "openingHours", DROP COLUMN "timeZone";
      DROP FUNCTION valid_branch_time_zone(varchar);
      DROP FUNCTION valid_branch_opening_hours(jsonb);
      DROP TRIGGER protect_reservation_number ON reservations;
      DROP FUNCTION protect_reservation_number();
      ALTER TABLE reservations DROP COLUMN "reservationNumber";
      ALTER TABLE customer_profiles DROP COLUMN "dateOfBirth";
    `);
  }
}
