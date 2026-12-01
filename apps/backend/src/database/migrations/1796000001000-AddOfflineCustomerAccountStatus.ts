import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddOfflineCustomerAccountStatus1796000001000 implements MigrationInterface {
  name = 'AddOfflineCustomerAccountStatus1796000001000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD COLUMN "accountStatus" character varying(32) NOT NULL DEFAULT 'ENABLED'`,
    );
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "passwordHash" DROP NOT NULL`);
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "users_account_status_check" CHECK ("accountStatus" IN ('ENABLED','PENDING'))`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD CONSTRAINT "users_password_status_check" CHECK (("accountStatus" = 'ENABLED' AND "passwordHash" IS NOT NULL) OR ("accountStatus" = 'PENDING' AND "passwordHash" IS NULL AND "role" = 'CUSTOMER'))`,
    );
    await queryRunner.query(
      `CREATE INDEX "idx_customer_profiles_phone_trgm" ON "customer_profiles" USING gin ("phone" gin_trgm_ops) WHERE "phone" IS NOT NULL`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "idx_customer_profiles_phone_trgm"`);
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "users_password_status_check"`);
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "users_account_status_check"`);
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "passwordHash" SET NOT NULL`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "accountStatus"`);
  }
}
