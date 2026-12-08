import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPaymentGatewayReference1796342400000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query(`ALTER TABLE payments
      ADD COLUMN "provider" varchar(16),
      ADD COLUMN "providerReference" varchar(255),
      ADD CONSTRAINT chk_payment_provider CHECK ("provider" IS NULL OR "provider" IN ('STRIPE')),
      ADD CONSTRAINT chk_payment_provider_reference CHECK (
        ("provider" IS NULL) = ("providerReference" IS NULL)
        AND ("provider" IS NULL OR "method" = 'CARD')
      )`);
    // A gateway object is recorded at most once, however often its confirmation is replayed.
    await runner.query(`CREATE UNIQUE INDEX uq_payments_provider_reference
      ON payments ("provider", "providerReference") WHERE "providerReference" IS NOT NULL`);
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query(
      `DO $$ BEGIN IF EXISTS (SELECT 1 FROM payments WHERE "provider" IS NOT NULL) THEN RAISE EXCEPTION 'Cannot roll back recorded gateway payments'; END IF; END $$`,
    );
    await runner.query(`DROP INDEX uq_payments_provider_reference`);
    await runner.query(`ALTER TABLE payments
      DROP CONSTRAINT chk_payment_provider_reference,
      DROP CONSTRAINT chk_payment_provider,
      DROP COLUMN "providerReference",
      DROP COLUMN "provider"`);
  }
}
