import type { MigrationInterface, QueryRunner } from 'typeorm';

export class IndexSubstringSearch1792368002000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    await runner.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    await runner.query(
      `CREATE INDEX idx_vehicles_search_trgm ON vehicles USING gin ((make || ' ' || model) gin_trgm_ops)`,
    );
    await runner.query(
      `CREATE INDEX idx_reservations_customer_search_trgm ON reservations USING gin (("customerName" || ' ' || "customerEmail") gin_trgm_ops)`,
    );
  }
  async down(runner: QueryRunner): Promise<void> {
    await runner.query('DROP INDEX idx_reservations_customer_search_trgm');
    await runner.query('DROP INDEX idx_vehicles_search_trgm');
    // The extension may also be used by other applications in the database.
  }
}
