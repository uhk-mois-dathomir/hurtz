import type { MigrationInterface, QueryRunner } from 'typeorm';
export class EnableAfterHoursReturnsByDefault1795900001000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(
      `ALTER TABLE branches ALTER COLUMN "afterHoursReturnInstructions" SET DEFAULT 'Vozidlo zaparkujte na označeném místě pro vrácení u pobočky, uzamkněte jej a klíče vložte do označené schránky. Poté v detailu rezervace nahlaste odevzdání. Pokud místo nebo schránku nenajdete, kontaktujte pobočku; klíče nenechávejte volně u vozidla.'`,
    );
    await runner.query(
      `UPDATE branches SET "afterHoursReturnInstructions" = DEFAULT WHERE "afterHoursReturnInstructions" IS NULL`,
    );
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      `ALTER TABLE branches ALTER COLUMN "afterHoursReturnInstructions" DROP DEFAULT`,
    );
    // Existing settings remain intact: a rollback cannot distinguish an accepted default from custom instructions.
  }
}
