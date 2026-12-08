import { resolve } from 'node:path';

import { config as loadEnv } from 'dotenv';
import { DataSource } from 'typeorm';

import { environmentSchema } from '../config/environment.schema';
import { AuditLog } from '../modules/audit/entities/audit-log.entity';
import { AuthSession } from '../modules/auth/entities/auth-session.entity';
import { User } from '../modules/auth/entities/user.entity';
import { Branch } from '../modules/branches/entities/branch.entity';
import { CustomerProfile } from '../modules/customers/entities/customer-profile.entity';
import { VehicleServiceRecord } from '../modules/fleet/entities/vehicle-service-record.entity';
import { OAuthClient } from '../modules/oauth/entities/oauth-client.entity';
import { OAuthGrant } from '../modules/oauth/entities/oauth-grant.entity';
import { PaymentVoid } from '../modules/payments/entities/payment-void.entity';
import { Payment } from '../modules/payments/entities/payment.entity';
import { HandoverReport } from '../modules/reservations/entities/handover-report.entity';
import { ReservationIdempotency } from '../modules/reservations/entities/reservation-idempotency.entity';
import { Reservation } from '../modules/reservations/entities/reservation.entity';
import { VehicleBlock } from '../modules/reservations/entities/vehicle-block.entity';
import { VehicleEvent } from '../modules/vehicles/entities/vehicle-event.entity';
import { VehicleImage } from '../modules/vehicles/entities/vehicle-image.entity';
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
  // CLI migrations deliberately have no request SQL timeouts.
  extra: { options: `-c hurtz.business_time_zone=${environment.BUSINESS_TIME_ZONE}` },
  entities: [
    VehicleServiceRecord,
    CustomerProfile,
    Payment,
    PaymentVoid,
    Vehicle,
    VehicleImage,
    Reservation,
    ReservationIdempotency,
    VehicleBlock,
    HandoverReport,
    User,
    AuthSession,
    AuditLog,
    Branch,
    VehicleEvent,
    OAuthClient,
    OAuthGrant,
  ],
  migrations: [`${__dirname}/migrations/*.{ts,js}`],
});

export default dataSource;
