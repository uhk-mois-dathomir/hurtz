import { ClsModule } from 'nestjs-cls';
import { ClsPluginTransactional } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { RateLimitsModule } from './modules/rate-limits/rate-limits.module';
import { SlowQueryLogger } from './common/database/slow-query.logger';
import { resolve } from 'node:path';

import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { getDataSourceToken, TypeOrmModule } from '@nestjs/typeorm';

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
        logger: new SlowQueryLogger(),
        maxQueryExecutionTime: config.getOrThrow<number>('DB_SLOW_QUERY_MS'),
        // Sized per replica: (DB_POOL_MAX + 2 limiter connections) * replicas must stay below the
        // PostgreSQL max_connections budget. Requests queue instead of
        // opening unbounded connections, and dead sockets are reclaimed.
        extra: {
          max: config.getOrThrow<number>('DB_POOL_MAX'),
          lock_timeout: config.getOrThrow<number>('DB_LOCK_TIMEOUT_MS'),
          statement_timeout: config.getOrThrow<number>('DB_STATEMENT_TIMEOUT_MS'),
          options: `-c hurtz.business_time_zone=${config.getOrThrow<string>('BUSINESS_TIME_ZONE')}`,

          connectionTimeoutMillis: config.getOrThrow<number>('DB_POOL_CONNECTION_TIMEOUT_MS'),
          idleTimeoutMillis: config.getOrThrow<number>('DB_POOL_IDLE_TIMEOUT_MS'),
        },
      }),
    }),
    ClsModule.forRoot({
      global: true,
      plugins: [
        new ClsPluginTransactional({
          imports: [TypeOrmModule],
          adapter: new TransactionalAdapterTypeOrm({ dataSourceToken: getDataSourceToken() }),
        }),
      ],
    }),
    RateLimitsModule,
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
