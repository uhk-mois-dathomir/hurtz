import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AlignTimestampDefaults1791650800000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE deposit_applications ALTER COLUMN "createdAt" SET DEFAULT now();
ALTER TABLE customer_profiles ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE payments ALTER COLUMN "createdAt" SET DEFAULT now();
ALTER TABLE payments ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE oauth_clients ALTER COLUMN "createdAt" SET DEFAULT now();
ALTER TABLE audit_logs ALTER COLUMN "createdAt" SET DEFAULT now();
ALTER TABLE branches ALTER COLUMN "createdAt" SET DEFAULT now();
ALTER TABLE branches ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE users ALTER COLUMN "createdAt" SET DEFAULT now();
ALTER TABLE users ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE auth_sessions ALTER COLUMN "createdAt" SET DEFAULT now();
ALTER TABLE vehicles ALTER COLUMN "createdAt" SET DEFAULT now();
ALTER TABLE vehicles ALTER COLUMN "updatedAt" SET DEFAULT now();
ALTER TABLE reservations ALTER COLUMN "createdAt" SET DEFAULT now();
ALTER TABLE reservation_idempotency ALTER COLUMN "createdAt" SET DEFAULT now();
ALTER TABLE vehicle_blocks ALTER COLUMN "createdAt" SET DEFAULT now();
ALTER TABLE vehicle_events ALTER COLUMN "createdAt" SET DEFAULT now();`);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE deposit_applications ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE customer_profiles ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE payments ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE payments ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE oauth_clients ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE audit_logs ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE branches ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE branches ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE users ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE users ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE auth_sessions ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE vehicles ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE vehicles ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE reservations ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE reservation_idempotency ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE vehicle_blocks ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE vehicle_events ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;`);
  }
}
