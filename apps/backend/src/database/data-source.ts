import { resolve } from 'node:path';

import { config as loadEnv } from 'dotenv';
import { DataSource } from 'typeorm';

import { AssistantConversation } from '../assistant/entities/assistant-conversation.entity';
import { AssistantMessage } from '../assistant/entities/assistant-message.entity';
import { AssistantPendingAction } from '../modules/approvals/entities/pending-action.entity';
import { environmentSchema } from '../config/environment.schema';
import { AuditLog } from '../modules/audit/entities/audit-log.entity';
import { Branch } from '../modules/branches/entities/branch.entity';
import { AuthSession } from '../modules/auth/entities/auth-session.entity';
import { User } from '../modules/auth/entities/user.entity';
import { Reservation } from '../modules/reservations/entities/reservation.entity';
import { ReservationIdempotency } from '../modules/reservations/entities/reservation-idempotency.entity';
import { VehicleBlock } from '../modules/reservations/entities/vehicle-block.entity';
import { VehicleEvent } from '../modules/vehicles/entities/vehicle-event.entity';
import { Vehicle } from '../modules/vehicles/entities/vehicle.entity';

// pnpm --filter runs scripts from apps/backend, while the .env is at the workspace root.
loadEnv({ path: resolve(__dirname, '../../../../.env') });

const environment = environmentSchema.parse(process.env);

const dataSource = new DataSource({
  type: 'postgres',
  host: environment.DB_HOST,
  port: environment.DB_PORT,
  username: environment.DB_USERNAME,
  password: environment.DB_PASSWORD,
  database: environment.DB_NAME,
  synchronize: false,
  entities: [
    Vehicle,
    Reservation,
    ReservationIdempotency,
    VehicleBlock,
    User,
    AuthSession,
    AuditLog,
    Branch,
    AssistantConversation,
    AssistantMessage,
    AssistantPendingAction,
    VehicleEvent,
  ],
  migrations: [`${__dirname}/migrations/*.{ts,js}`],
});

export default dataSource;
