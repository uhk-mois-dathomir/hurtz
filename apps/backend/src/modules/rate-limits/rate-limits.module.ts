import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RateLimitWindow } from '../../common/database/rate-limit-window.entity';
import { PostgresRateLimiter } from '../../common/security/postgres-rate-limiter';

@Global()
@Module({
  imports: [TypeOrmModule.forFeature([RateLimitWindow])],
  providers: [PostgresRateLimiter],
  exports: [PostgresRateLimiter],
})
export class RateLimitsModule {}
