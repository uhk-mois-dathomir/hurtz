import type { MigrationInterface, QueryRunner } from 'typeorm';
export class AddVehicleImages1791661600000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE vehicle_images (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "vehicleId" uuid NOT NULL CONSTRAINT fk_vehicle_image_vehicle REFERENCES vehicles(id) ON DELETE CASCADE,
      url varchar(2048) NOT NULL,
      position smallint NOT NULL,
      description varchar(240) NOT NULL,
      CONSTRAINT chk_vehicle_image_position CHECK (position BETWEEN 0 AND 19),
      CONSTRAINT chk_vehicle_image_url CHECK (url ~ '^https?://[^[:space:]]+$'),
      CONSTRAINT chk_vehicle_image_description CHECK (length(btrim(description)) > 0)
    ); CREATE UNIQUE INDEX idx_vehicle_images_order ON vehicle_images ("vehicleId", position);`);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE vehicle_images');
  }
}
