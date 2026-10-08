import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ProtectBranchDeactivation1791439200000 implements MigrationInterface {
  name = 'ProtectBranchDeactivation1791439200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // Application checks alone cannot protect against concurrent reservations.
    // Branch row locks taken by booking/activation serialize with this trigger.
    await queryRunner.query(`
      CREATE FUNCTION prevent_branch_deactivation_with_rentals()
      RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM vehicles v
          WHERE v."branchName" = OLD.name
            AND (
              v.status = 'RENTED'
              OR EXISTS (
                SELECT 1 FROM reservations r
                WHERE r."vehicleId" = v.id
                  AND r.status = 'CONFIRMED'
                  AND (
                    r."endAt" > CURRENT_TIMESTAMP
                    OR (r."pickupAt" IS NOT NULL AND r."returnAt" IS NULL)
                  )
              )
            )
        ) THEN
          RAISE EXCEPTION 'Branch has active or future rentals'
            USING ERRCODE = '23514', CONSTRAINT = 'branch_active_rentals';
        END IF;
        RETURN NEW;
      END $$;
    `);
    await queryRunner.query(`
      CREATE TRIGGER prevent_branch_deactivation
      BEFORE UPDATE OF "isActive" ON branches
      FOR EACH ROW
      WHEN (OLD."isActive" IS TRUE AND NEW."isActive" IS FALSE)
      EXECUTE FUNCTION prevent_branch_deactivation_with_rentals()
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TRIGGER IF EXISTS prevent_branch_deactivation ON branches');
    await queryRunner.query('DROP FUNCTION IF EXISTS prevent_branch_deactivation_with_rentals()');
  }
}
