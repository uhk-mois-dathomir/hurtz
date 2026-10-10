import type { MigrationInterface, QueryRunner } from 'typeorm';

export class StabilizeReservationNumberDefault1791668800000 implements MigrationInterface {
  name = 'StabilizeReservationNumberDefault1791668800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE FUNCTION next_reservation_number() RETURNS varchar LANGUAGE sql VOLATILE AS $$
          SELECT ('HZ-' || nextval('reservation_number_seq'::regclass)::text)::varchar
        $$`);
    await queryRunner.query(
      `ALTER TABLE "reservations" ALTER COLUMN "reservationNumber" SET DEFAULT next_reservation_number()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "reservations" ALTER COLUMN "reservationNumber" SET DEFAULT ('HZ-'|| (nextval('reservation_number_seq')))`,
    );
    await queryRunner.query('DROP FUNCTION next_reservation_number()');
  }
}
