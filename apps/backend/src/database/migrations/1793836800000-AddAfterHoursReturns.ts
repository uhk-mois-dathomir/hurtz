import type { MigrationInterface, QueryRunner } from 'typeorm';

const pickupIsClosed = 'NOT branch_open_at(NEW."pickupBranchId", NEW."startAt")';
const returnIsClosed = 'NOT branch_open_at(NEW."returnBranchId", NEW."endAt")';
const returnHasNoKeyDrop = `NOT EXISTS (
  SELECT 1 FROM branches WHERE id = NEW."returnBranchId"
    AND "afterHoursReturnInstructions" IS NOT NULL FOR SHARE
)`;

function guardReservationOpeningHours(closedReturn: string): string {
  return `
CREATE OR REPLACE FUNCTION public.guard_reservation_opening_hours() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN
  IF NEW.status = 'CONFIRMED' AND
    (${pickupIsClosed} OR (${closedReturn})) THEN
    RAISE EXCEPTION 'Branch is closed at the selected handover time'
      USING ERRCODE = '23514', CONSTRAINT = 'reservation_branch_open';
  END IF;
  RETURN NEW;
END $$;
`;
}

const originalDemoHours = JSON.stringify([
  ...[1, 2, 3, 4, 5].map((dayOfWeek) => ({ dayOfWeek, opensAt: '08:00', closesAt: '18:00' })),
  { dayOfWeek: 6, opensAt: '09:00', closesAt: '13:00' },
]);
const sundayHours = JSON.stringify([{ dayOfWeek: 7, opensAt: '09:00', closesAt: '13:00' }]);
const demoBranchIds = [
  'be1378c2-82cc-413b-9430-000000000001',
  'be1378c2-82cc-413b-9430-000000000002',
];

export class AddAfterHoursReturns1793836800000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE branches ADD "afterHoursReturnInstructions" varchar(1000),
        ADD CONSTRAINT chk_branch_after_hours_return_instructions
          CHECK ("afterHoursReturnInstructions" ~ '[^[:space:]]')
    `);
    await queryRunner.query(
      guardReservationOpeningHours(`${returnIsClosed} AND ${returnHasNoKeyDrop}`),
    );

    // Existing demo seeds are skipped on startup. Expand only the original schedule.
    await queryRunner.query(
      `UPDATE branches SET "openingHours" = $2::jsonb || $3::jsonb
        WHERE id = ANY($1::uuid[]) AND "openingHours" = $2::jsonb
          AND EXISTS (SELECT 1 FROM database_seeds WHERE name = 'demo-fleet')`,
      [demoBranchIds, originalDemoHours, sundayHours],
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(guardReservationOpeningHours(returnIsClosed));
    await queryRunner.query('ALTER TABLE branches DROP COLUMN "afterHoursReturnInstructions"');
    await queryRunner.query(
      `UPDATE branches SET "openingHours" = $2::jsonb
        WHERE id = ANY($1::uuid[]) AND "openingHours" = ($2::jsonb || $3::jsonb)
          AND EXISTS (SELECT 1 FROM database_seeds WHERE name = 'demo-fleet')`,
      [demoBranchIds, originalDemoHours, sundayHours],
    );
  }
}
