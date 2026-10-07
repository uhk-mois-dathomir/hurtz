import 'dotenv/config';
import { DataSource } from 'typeorm';

import { AssistantConversation } from '../assistant/entities/assistant-conversation.entity';
import { AssistantMessage } from '../assistant/entities/assistant-message.entity';
import { environmentSchema } from '../config/environment.schema';
import { AuditLog } from '../modules/audit/entities/audit-log.entity';
import { Branch } from '../modules/branches/entities/branch.entity';
import { AuthSession } from '../modules/auth/entities/auth-session.entity';
import { User } from '../modules/auth/entities/user.entity';
import { Reservation } from '../modules/reservations/entities/reservation.entity';
import { VehicleEvent } from '../modules/vehicles/entities/vehicle-event.entity';
import { Vehicle } from '../modules/vehicles/entities/vehicle.entity';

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
    User,
    AuthSession,
    AuditLog,
    Branch,
    AssistantConversation,
    AssistantMessage,
    VehicleEvent,
  ],
  migrations: [`${__dirname}/migrations/*.{ts,js}`],
});

export default dataSource;
