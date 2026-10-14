import { resolve } from 'node:path';

import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CustomersModule } from './modules/customers/customers.module';
import { PaymentsModule } from './modules/payments/payments.module';

import { environmentSchema } from './config/environment.schema';
import { initializeDataSource } from './database/initialize-data-source';
import { HealthModule } from './modules/health/health.module';
import { WeatherModule } from './integrations/weather/weather.module';
import { MaintenanceModule } from './modules/maintenance/maintenance.module';
import { McpModule } from './modules/mcp/mcp.module';
import { AdminModule } from './modules/admin/admin.module';
import { AuthModule } from './modules/auth/auth.module';
import { BranchesModule } from './modules/branches/branches.module';
import { FleetModule } from './modules/fleet/fleet.module';
import { ReservationsModule } from './modules/reservations/reservations.module';
import { OAuthModule } from './modules/oauth/oauth.module';
import { VehiclesModule } from './modules/vehicles/vehicles.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: resolve(__dirname, '../../../.env'),
      validate: (config: Record<string, unknown>) => environmentSchema.parse(config),
    }),
    TypeOrmModule.forRootAsync({
      dataSourceFactory: (options) => {
        if (options === undefined) throw new Error('Missing database configuration');
        return initializeDataSource(options);
      },
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.getOrThrow<string>('DB_HOST'),
        port: config.getOrThrow<number>('DB_PORT'),
        username: config.getOrThrow<string>('DB_USERNAME'),
        password: config.getOrThrow<string>('DB_PASSWORD'),
        database: config.getOrThrow<string>('DB_NAME'),
        autoLoadEntities: true,
        synchronize: false,
        migrations: [resolve(__dirname, 'database/migrations/*.{ts,js}')],
        logging: false,
        // Sized per replica: DB_POOL_MAX * replicas must stay below the
        // PostgreSQL max_connections budget. Requests queue instead of
        // opening unbounded connections, and dead sockets are reclaimed.
        extra: {
          max: config.getOrThrow<number>('DB_POOL_MAX'),
          connectionTimeoutMillis: config.getOrThrow<number>('DB_POOL_CONNECTION_TIMEOUT_MS'),
          idleTimeoutMillis: config.getOrThrow<number>('DB_POOL_IDLE_TIMEOUT_MS'),
        },
      }),
    }),
    CustomersModule,
    PaymentsModule,
    HealthModule,
    AuthModule,
    BranchesModule,
    VehiclesModule,
    ReservationsModule,
    FleetModule,
    AdminModule,
    WeatherModule,
    McpModule,
    OAuthModule,
    MaintenanceModule,
  ],
})
export class AppModule {}
