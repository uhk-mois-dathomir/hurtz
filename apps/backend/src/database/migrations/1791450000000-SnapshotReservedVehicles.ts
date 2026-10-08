import type { MigrationInterface, QueryRunner } from 'typeorm';

export class SnapshotReservedVehicles1791450000000 implements MigrationInterface {
  name = 'SnapshotReservedVehicles1791450000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE reservations ADD COLUMN "vehicleSnapshot" jsonb');

    // Past vehicle specifications cannot be reconstructed; preserve available
    // vehicle attributes and the original booking price for legacy records.
    await queryRunner.query(`
      UPDATE reservations reservation
      SET "vehicleSnapshot" = jsonb_build_object(
        'id', vehicle.id,
        'make', vehicle.make,
        'model', vehicle.model,
        'category', vehicle.category,
        'transmission', vehicle.transmission,
        'fuelType', vehicle."fuelType",
        'seats', vehicle.seats,
        'dailyRate', reservation."dailyRateSnapshot",
        'currency', trim(reservation.currency),
        'branchName', vehicle."branchName"
      )
      FROM vehicles vehicle
      WHERE reservation."vehicleId" = vehicle.id
    `);

    await queryRunner.query('ALTER TABLE reservations ALTER COLUMN "vehicleSnapshot" SET NOT NULL');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE reservations DROP COLUMN "vehicleSnapshot"');
  }
}
