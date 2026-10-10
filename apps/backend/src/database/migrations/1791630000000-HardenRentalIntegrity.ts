import type { MigrationInterface, QueryRunner } from 'typeorm';

export class HardenRentalIntegrity1791630000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE branches ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid();
      ALTER TABLE vehicles DROP CONSTRAINT fk_vehicles_branch_name;
      ALTER TABLE branches DROP CONSTRAINT branches_pkey;
      ALTER TABLE branches ADD CONSTRAINT branches_pkey PRIMARY KEY (id),
        ADD CONSTRAINT uq_branches_name UNIQUE (name);
      ALTER TABLE vehicles ADD CONSTRAINT fk_vehicles_branch_name
        FOREIGN KEY ("branchName") REFERENCES branches(name) ON UPDATE CASCADE ON DELETE RESTRICT;
      ALTER TABLE vehicles ADD COLUMN "branchId" uuid;
      UPDATE vehicles v SET "branchId" = b.id FROM branches b WHERE b.name = v."branchName";
      ALTER TABLE vehicles ALTER COLUMN "branchId" SET NOT NULL;
      ALTER TABLE vehicles ADD CONSTRAINT fk_vehicles_branch_id
        FOREIGN KEY ("branchId") REFERENCES branches(id) ON DELETE RESTRICT;
      CREATE INDEX idx_vehicles_branch_id ON vehicles ("branchId");
      CREATE FUNCTION sync_vehicle_branch() RETURNS trigger LANGUAGE plpgsql AS $$
      DECLARE resolved_id uuid;
      BEGIN
        SELECT id INTO resolved_id FROM branches WHERE name = NEW."branchName";
        IF resolved_id IS NULL THEN
          RAISE EXCEPTION 'Unknown branch' USING ERRCODE = '23503';
        END IF;
        IF TG_OP = 'INSERT' AND NEW."branchId" IS NOT NULL AND NEW."branchId" <> resolved_id THEN
          RAISE EXCEPTION 'Branch identifier and name disagree' USING ERRCODE = '23514';
        END IF;
        IF TG_OP = 'UPDATE' AND NEW."branchName" = OLD."branchName"
          AND NEW."branchId" IS DISTINCT FROM OLD."branchId" AND NEW."branchId" <> resolved_id THEN
          RAISE EXCEPTION 'Branch identifier and name disagree' USING ERRCODE = '23514';
        END IF;
        NEW."branchId" := resolved_id;
        RETURN NEW;
      END $$;
      CREATE TRIGGER sync_vehicle_branch BEFORE INSERT OR UPDATE OF "branchName", "branchId" ON vehicles
        FOR EACH ROW EXECUTE FUNCTION sync_vehicle_branch();

      ALTER TABLE reservations
        ADD COLUMN "pickupBranchId" uuid,
        ADD COLUMN "returnBranchId" uuid,
        ADD COLUMN "pickupBranchNameSnapshot" varchar(120),
        ADD COLUMN "returnBranchNameSnapshot" varchar(120),
        ADD COLUMN "pickupFuelPercent" smallint,
        ADD COLUMN "returnFuelPercent" smallint,
        ADD COLUMN "pickupConditionNotes" varchar(2000),
        ADD COLUMN "returnConditionNotes" varchar(2000);
      UPDATE reservations r SET
        "pickupBranchId" = COALESCE((SELECT id FROM branches WHERE name = r."vehicleSnapshot"->>'branchName'), v."branchId"),
        "returnBranchId" = COALESCE((SELECT id FROM branches WHERE name = r."vehicleSnapshot"->>'branchName'), v."branchId"),
        "pickupBranchNameSnapshot" = COALESCE(r."vehicleSnapshot"->>'branchName', v."branchName"),
        "returnBranchNameSnapshot" = COALESCE(r."vehicleSnapshot"->>'branchName', v."branchName")
      FROM vehicles v WHERE r."vehicleId" = v.id;
      ALTER TABLE reservations
        ALTER COLUMN "pickupBranchId" SET NOT NULL,
        ALTER COLUMN "returnBranchId" SET NOT NULL,
        ALTER COLUMN "pickupBranchNameSnapshot" SET NOT NULL,
        ALTER COLUMN "returnBranchNameSnapshot" SET NOT NULL,
        ADD CONSTRAINT fk_reservations_pickup_branch FOREIGN KEY ("pickupBranchId") REFERENCES branches(id) ON DELETE RESTRICT,
        ADD CONSTRAINT fk_reservations_return_branch FOREIGN KEY ("returnBranchId") REFERENCES branches(id) ON DELETE RESTRICT,
        ADD CONSTRAINT chk_reservations_lifecycle CHECK (
          (status = 'CONFIRMED' AND "returnAt" IS NULL) OR
          (status = 'COMPLETED' AND "pickupAt" IS NOT NULL AND "returnAt" IS NOT NULL) OR
          (status IN ('CANCELLED', 'NO_SHOW') AND "pickupAt" IS NULL AND "returnAt" IS NULL)
        ),
        ADD CONSTRAINT chk_reservations_pickup_fuel CHECK ("pickupFuelPercent" BETWEEN 0 AND 100),
        ADD CONSTRAINT chk_reservations_return_fuel CHECK ("returnFuelPercent" BETWEEN 0 AND 100),
        ADD CONSTRAINT chk_reservations_handover CHECK (
          ("pickupAt" IS NOT NULL OR ("pickupFuelPercent" IS NULL AND "pickupConditionNotes" IS NULL)) AND
          ("returnAt" IS NOT NULL OR ("returnFuelPercent" IS NULL AND "returnConditionNotes" IS NULL))
        );
      CREATE INDEX idx_reservations_pickup_branch ON reservations ("pickupBranchId");
      CREATE INDEX idx_reservations_return_branch ON reservations ("returnBranchId");
      CREATE FUNCTION default_reservation_branches() RETURNS trigger LANGUAGE plpgsql AS $$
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
      CREATE TRIGGER default_reservation_branches BEFORE INSERT ON reservations
        FOR EACH ROW EXECUTE FUNCTION default_reservation_branches();

      CREATE FUNCTION guard_rental_calendar() RETURNS trigger LANGUAGE plpgsql AS $$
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
      CREATE TRIGGER guard_reservation_calendar BEFORE INSERT OR UPDATE OF "vehicleId", "startAt", "endAt", status, "pickupBranchId", "returnBranchId"
        ON reservations FOR EACH ROW EXECUTE FUNCTION guard_rental_calendar();
      CREATE TRIGGER guard_maintenance_calendar BEFORE INSERT OR UPDATE OF "vehicleId", "startAt", "endAt"
        ON vehicle_blocks FOR EACH ROW EXECUTE FUNCTION guard_rental_calendar();
    `);
    for (const table of ['branches', 'vehicles', 'vehicle_events']) {
      await queryRunner.query(`ALTER TABLE ${table} ADD CONSTRAINT chk_${table}_coordinates CHECK (
        (latitude IS NULL) = (longitude IS NULL) AND latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180
      )`);
    }
    await queryRunner.query(`CREATE OR REPLACE FUNCTION prevent_branch_deactivation_with_rentals()
      RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF EXISTS (SELECT 1 FROM vehicles v WHERE v."branchId" = OLD.id AND v.status = 'RENTED')
          OR EXISTS (SELECT 1 FROM reservations r WHERE
            (r."pickupBranchId" = OLD.id OR r."returnBranchId" = OLD.id) AND r.status = 'CONFIRMED'
            AND (r."endAt" > CURRENT_TIMESTAMP OR (r."pickupAt" IS NOT NULL AND r."returnAt" IS NULL))) THEN
          RAISE EXCEPTION 'Branch has active or future rentals' USING ERRCODE = '23514', CONSTRAINT = 'branch_active_rentals';
        END IF;
        RETURN NEW;
      END $$;`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['branches', 'vehicles', 'vehicle_events']) {
      await queryRunner.query(`ALTER TABLE ${table} DROP CONSTRAINT chk_${table}_coordinates`);
    }
    await queryRunner.query(`
      CREATE OR REPLACE FUNCTION prevent_branch_deactivation_with_rentals() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        IF EXISTS (SELECT 1 FROM vehicles v WHERE v."branchName" = OLD.name AND (v.status = 'RENTED'
          OR EXISTS (SELECT 1 FROM reservations r WHERE r."vehicleId" = v.id AND r.status = 'CONFIRMED'
          AND (r."endAt" > CURRENT_TIMESTAMP OR (r."pickupAt" IS NOT NULL AND r."returnAt" IS NULL))))) THEN
          RAISE EXCEPTION 'Branch has active or future rentals' USING ERRCODE = '23514', CONSTRAINT = 'branch_active_rentals';
        END IF; RETURN NEW; END $$;
      DROP TRIGGER guard_reservation_calendar ON reservations;
      DROP TRIGGER guard_maintenance_calendar ON vehicle_blocks;
      DROP FUNCTION guard_rental_calendar();
      DROP TRIGGER default_reservation_branches ON reservations;
      DROP FUNCTION default_reservation_branches();
      ALTER TABLE reservations DROP CONSTRAINT chk_reservations_lifecycle, DROP CONSTRAINT chk_reservations_handover,
        DROP COLUMN "pickupBranchId", DROP COLUMN "returnBranchId",
        DROP COLUMN "pickupBranchNameSnapshot", DROP COLUMN "returnBranchNameSnapshot",
        DROP COLUMN "pickupFuelPercent", DROP COLUMN "returnFuelPercent",
        DROP COLUMN "pickupConditionNotes", DROP COLUMN "returnConditionNotes";
      DROP TRIGGER sync_vehicle_branch ON vehicles;
      DROP FUNCTION sync_vehicle_branch();
      ALTER TABLE vehicles DROP COLUMN "branchId";
      ALTER TABLE vehicles DROP CONSTRAINT fk_vehicles_branch_name;
      ALTER TABLE branches DROP CONSTRAINT branches_pkey, DROP CONSTRAINT uq_branches_name;
      ALTER TABLE branches DROP COLUMN id;
      ALTER TABLE branches ADD CONSTRAINT branches_pkey PRIMARY KEY (name);
      ALTER TABLE vehicles ADD CONSTRAINT fk_vehicles_branch_name FOREIGN KEY ("branchName") REFERENCES branches(name)
        ON UPDATE CASCADE ON DELETE RESTRICT;
    `);
  }
}
