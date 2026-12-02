import type { MigrationInterface, QueryRunner } from 'typeorm';

// Frozen expressions must match search-text.ts when this migration is introduced.
const PUBLIC_SEARCH = String.raw`lower(regexp_replace(normalize(make || ' ' || model, NFD), U&'[\0300-\036f]', '', 'g'))`;
const FLEET_SEARCH = String.raw`lower(regexp_replace(normalize(make || ' ' || model || ' ' || "registrationPlate" || ' ' || vin, NFD), U&'[\0300-\036f]', '', 'g'))`;

export class NormalizeVehicleSearch1796169602000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query('DROP INDEX idx_vehicles_search_trgm');
    await runner.query(
      `CREATE INDEX idx_vehicles_search_trgm ON vehicles USING gin ((${PUBLIC_SEARCH}) gin_trgm_ops)`,
    );
    await runner.query(
      `CREATE INDEX idx_vehicles_fleet_search_trgm ON vehicles USING gin ((${FLEET_SEARCH}) gin_trgm_ops)`,
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP INDEX idx_vehicles_fleet_search_trgm');
    await runner.query('DROP INDEX idx_vehicles_search_trgm');
    await runner.query(
      `CREATE INDEX idx_vehicles_search_trgm ON vehicles USING gin ((make || ' ' || model) gin_trgm_ops)`,
    );
  }
}
