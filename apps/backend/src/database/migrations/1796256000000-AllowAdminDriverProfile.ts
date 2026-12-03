import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AllowAdminDriverProfile1796256000000 implements MigrationInterface {
  name = 'AllowAdminDriverProfile1796256000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
CREATE OR REPLACE FUNCTION public.guard_customer_profile() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = NEW."userId" AND role IN ('CUSTOMER', 'ADMIN')) THEN
    RAISE EXCEPTION 'Profile owner must be an existing user' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
CREATE OR REPLACE FUNCTION public.guard_customer_profile() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = NEW."userId" AND role = 'CUSTOMER') THEN
    RAISE EXCEPTION 'Profile owner must be a customer' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
`);
  }
}
