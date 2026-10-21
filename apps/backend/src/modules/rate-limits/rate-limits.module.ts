import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { NestRateLimitGuard, NestRateLimiter } from '../../common/security/nestjs-rate-limiter';

@Global()
@Module({
  imports: [ThrottlerModule.forRoot([{ name: 'hurtz', ttl: 60_000, limit: 120 }])],
  providers: [
    NestRateLimiter,
    NestRateLimitGuard,
    { provide: APP_GUARD, useExisting: NestRateLimitGuard },
  ],
  exports: [NestRateLimiter],
})
export class RateLimitsModule {}
