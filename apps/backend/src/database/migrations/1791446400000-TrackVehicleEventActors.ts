import type { MigrationInterface, QueryRunner } from 'typeorm';

export class TrackVehicleEventActors1791446400000 implements MigrationInterface {
  name = 'TrackVehicleEventActors1791446400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE vehicle_events ADD COLUMN "actorUserId" uuid');
    await queryRunner.query(
      'ALTER TABLE vehicle_events ADD CONSTRAINT fk_vehicle_events_actor ' +
        'FOREIGN KEY ("actorUserId") REFERENCES users(id) ON DELETE SET NULL',
    );
    await queryRunner.query(
      'CREATE INDEX idx_vehicle_events_actor_created ON vehicle_events ("actorUserId", "createdAt" DESC)',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS idx_vehicle_events_actor_created');
    await queryRunner.query('ALTER TABLE vehicle_events DROP CONSTRAINT IF EXISTS fk_vehicle_events_actor');
    await queryRunner.query('ALTER TABLE vehicle_events DROP COLUMN IF EXISTS "actorUserId"');
  }
}
