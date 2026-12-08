import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddHandoverReports1796342401000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`CREATE TABLE handover_reports (
      "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
      "reservationId" uuid NOT NULL,
      "stage" varchar(16) NOT NULL,
      "checklist" jsonb NOT NULL,
      "odometerKm" integer NOT NULL,
      "fuelPercent" smallint,
      "conditionNotes" varchar(2000),
      "submittedBy" uuid NOT NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT pk_handover_reports PRIMARY KEY ("id"),
      CONSTRAINT fk_handover_reports_reservation FOREIGN KEY ("reservationId")
        REFERENCES reservations(id) ON DELETE RESTRICT,
      CONSTRAINT fk_handover_reports_submitter FOREIGN KEY ("submittedBy")
        REFERENCES users(id) ON DELETE RESTRICT,
      CONSTRAINT chk_handover_reports_stage CHECK ("stage" IN ('PICKUP','RETURN')),
      CONSTRAINT chk_handover_reports_odometer CHECK ("odometerKm" >= 0),
      CONSTRAINT chk_handover_reports_fuel CHECK (
        "fuelPercent" IS NULL OR ("fuelPercent" >= 0 AND "fuelPercent" <= 100)
      ),
      CONSTRAINT chk_handover_reports_checklist CHECK (jsonb_typeof(checklist) = 'array'),
      CONSTRAINT chk_handover_reports_notes CHECK (
        "conditionNotes" IS NULL OR length(btrim("conditionNotes")) > 0
      )
    )`);
    // One report per hand-over; also serves the lookup by reservation.
    await runner.query(
      `CREATE UNIQUE INDEX uq_handover_reports_reservation_stage ON handover_reports ("reservationId", "stage")`,
    );
    await runner.query(
      `CREATE INDEX idx_handover_reports_submitter ON handover_reports ("submittedBy")`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`DROP TABLE handover_reports`);
  }
}
