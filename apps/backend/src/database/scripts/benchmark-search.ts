import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { z } from 'zod';
import dataSource from '../data-source';
import { assertSafeE2eDatabase } from '../tests/test-database.guard';

const planSchema = z.array(
  z.object({
    'QUERY PLAN': z.array(
      z
        .object({ 'Execution Time': z.number(), Plan: z.record(z.string(), z.unknown()) })
        .passthrough(),
    ),
  }),
);

async function main(): Promise<void> {
  assertSafeE2eDatabase();
  await dataSource.initialize();
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  try {
    // Temporary fixtures never touch the application's tables or production data.
    await runner.query(
      'CREATE TEMP TABLE bench_vehicles (id integer PRIMARY KEY, make text NOT NULL, model text NOT NULL)',
    );
    await runner.query(
      'CREATE TEMP TABLE bench_reservations (id integer PRIMARY KEY, "vehicleId" integer NOT NULL, "customerName" text NOT NULL, "customerEmail" text NOT NULL)',
    );
    await runner.query(
      `INSERT INTO bench_vehicles SELECT n, 'Make' || (n % 50), CASE WHEN n % 10000 = 0 THEN 'NeedleModel' ELSE 'Model' || (n % 1000) END FROM generate_series(1,50000) n`,
    );
    await runner.query(
      `INSERT INTO bench_reservations SELECT n, (n % 50000) + 1, CASE WHEN n % 10000 = 0 THEN 'RareCustomerLong' ELSE 'Customer' || n END, 'user' || n || '@example.test' FROM generate_series(1,200000) n`,
    );
    await runner.query(
      'CREATE INDEX bench_reservation_vehicle ON bench_reservations ("vehicleId")',
    );
    await runner.query('ANALYZE bench_vehicles');
    await runner.query('ANALYZE bench_reservations');
    const cases = [
      {
        name: 'vehicles',
        before: `SELECT id FROM bench_vehicles WHERE concat_ws(' ', make, model) ILIKE $1`,
        after: `SELECT id FROM bench_vehicles WHERE (make || ' ' || model) ILIKE $1`,
        params: ['%NeedleModel%'],
      },
      ...['NeedleModel', 'RareCustomerLong'].map((anchor) => ({
        name: `reservations:${anchor}`,
        before: `SELECT r.id FROM bench_reservations r JOIN bench_vehicles v ON v.id = r."vehicleId" WHERE concat_ws(' ', r."customerName", r."customerEmail", v.make, v.model) ILIKE $1`,
        after: `SELECT r.id FROM bench_reservations r JOIN bench_vehicles v ON v.id = r."vehicleId" WHERE concat_ws(' ', r."customerName", r."customerEmail", v.make, v.model) ILIKE $1 AND r.id IN (SELECT c.id FROM bench_reservations c WHERE (c."customerName" || ' ' || c."customerEmail") ILIKE $1 UNION SELECT b.id FROM bench_vehicles m JOIN bench_reservations b ON b."vehicleId" = m.id WHERE (m.make || ' ' || m.model) ILIKE $1)`,
        params: [`%${anchor}%`],
      })),
    ];
    const measurements: Record<string, unknown>[] = [];
    for (const item of cases) {
      const before: unknown = await runner.query(
        `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${item.before}`,
        item.params,
      );
      measurements.push({
        name: item.name,
        before: planSchema.parse(before)[0]?.['QUERY PLAN'][0],
      });
    }
    await runner.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');
    await runner.query(
      `CREATE INDEX bench_vehicle_trgm ON bench_vehicles USING gin ((make || ' ' || model) gin_trgm_ops)`,
    );
    await runner.query(
      `CREATE INDEX bench_customer_trgm ON bench_reservations USING gin (("customerName" || ' ' || "customerEmail") gin_trgm_ops)`,
    );
    await runner.query('ANALYZE bench_vehicles');
    await runner.query('ANALYZE bench_reservations');
    for (const [index, item] of cases.entries()) {
      const after: unknown = await runner.query(
        `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${item.after}`,
        item.params,
      );
      const beforeRows: unknown = await runner.query(item.before, item.params);
      const afterRows: unknown = await runner.query(item.after, item.params);
      const ids = z.array(z.object({ id: z.number() }));
      assert.deepEqual(
        ids
          .parse(beforeRows)
          .map((row) => row.id)
          .sort((a, b) => a - b),
        ids
          .parse(afterRows)
          .map((row) => row.id)
          .sort((a, b) => a - b),
      );
      const row = measurements[index];
      if (row !== undefined) {
        row.after = planSchema.parse(after)[0]?.['QUERY PLAN'][0];
        row.identicalResults = true;
      }
    }
    const report = {
      fixture: {
        vehicles: 50000,
        reservations: 200000,
        data: 'synthetic temporary tables; not a production load test',
      },
      measurements,
    };
    if (process.argv[2]) await writeFile(process.argv[2], JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  } finally {
    await runner.release();
    await dataSource.destroy();
  }
}
void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
