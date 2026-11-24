import type { MigrationInterface, QueryRunner } from 'typeorm';

// Real public locations across Hradec Králové assigned to currently rented (not yet returned)
// vehicles so they appear at realistic city positions on the fleet map.
const HRADEC_KRALOVE_RENTED_COORDINATES = `
VALUES
  (1, 50.209300::numeric(9, 6), 15.832800::numeric(9, 6)),
  (2, 50.212400::numeric(9, 6), 15.826600::numeric(9, 6)),
  (3, 50.214500::numeric(9, 6), 15.810900::numeric(9, 6)),
  (4, 50.197700::numeric(9, 6), 15.847300::numeric(9, 6)),
  (5, 50.199500::numeric(9, 6), 15.825600::numeric(9, 6)),
  (6, 50.214800::numeric(9, 6), 15.828900::numeric(9, 6)),
  (7, 50.204400::numeric(9, 6), 15.829500::numeric(9, 6)),
  (8, 50.212100::numeric(9, 6), 15.814700::numeric(9, 6))
`;

export class SyncVehicleCoordinates1793836900000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    // Non-rented vehicles inherit the coordinates of their assigned branch.
    await queryRunner.query(`
      UPDATE vehicles AS vehicle
      SET
        latitude = branch.latitude,
        longitude = branch.longitude,
        "updatedAt" = CURRENT_TIMESTAMP
      FROM branches AS branch
      WHERE vehicle."branchId" = branch.id
        AND vehicle.status <> 'RENTED'
        AND branch.latitude IS NOT NULL
        AND branch.longitude IS NOT NULL;
    `);

    // Currently rented (not yet returned) vehicles receive distinct real positions in Hradec Králové.
    await queryRunner.query(`
      WITH rented_vehicles AS (
        SELECT
          id,
          (((ROW_NUMBER() OVER (ORDER BY id) - 1) % 8) + 1) AS slot
        FROM vehicles
        WHERE status = 'RENTED'
      ),
      city_points(slot, latitude, longitude) AS (
        ${HRADEC_KRALOVE_RENTED_COORDINATES}
      )
      UPDATE vehicles AS vehicle
      SET
        latitude = point.latitude,
        longitude = point.longitude,
        "updatedAt" = CURRENT_TIMESTAMP
      FROM rented_vehicles AS rented
      JOIN city_points AS point ON point.slot = rented.slot
      WHERE vehicle.id = rented.id;
    `);
  }

  async down(): Promise<void> {
    // Irreversible data backfill; previous per-vehicle coordinates are not retained.
  }
}
