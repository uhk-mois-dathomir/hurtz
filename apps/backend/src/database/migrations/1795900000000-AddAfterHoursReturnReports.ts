import type { MigrationInterface, QueryRunner } from 'typeorm';
export class AddAfterHoursReturnReports1795900000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`ALTER TABLE reservations
      ADD COLUMN "afterHoursReturnReportedAt" timestamptz,
      ADD COLUMN "afterHoursReturnNotes" varchar(2000),
      ADD COLUMN "afterHoursReturnInstructionsSnapshot" varchar(1000),
      ADD CONSTRAINT chk_reservations_dropoff_report CHECK (
        ("afterHoursReturnReportedAt" IS NULL AND "afterHoursReturnNotes" IS NULL AND "afterHoursReturnInstructionsSnapshot" IS NULL)
        OR ("afterHoursReturnReportedAt" IS NOT NULL AND "pickupAt" IS NOT NULL AND "afterHoursReturnReportedAt" >= "pickupAt" AND status IN ('CONFIRMED', 'COMPLETED') AND "afterHoursReturnInstructionsSnapshot" IS NOT NULL AND length(btrim("afterHoursReturnInstructionsSnapshot")) > 0)
      )`);
    await runner.query(
      `CREATE INDEX idx_reservations_unverified_dropoff ON reservations ("afterHoursReturnReportedAt") WHERE "afterHoursReturnReportedAt" IS NOT NULL AND "returnAt" IS NULL`,
    );
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query(`DROP INDEX idx_reservations_unverified_dropoff`);
    await runner.query(
      `ALTER TABLE reservations DROP CONSTRAINT chk_reservations_dropoff_report, DROP COLUMN "afterHoursReturnReportedAt", DROP COLUMN "afterHoursReturnNotes", DROP COLUMN "afterHoursReturnInstructionsSnapshot"`,
    );
  }
}
