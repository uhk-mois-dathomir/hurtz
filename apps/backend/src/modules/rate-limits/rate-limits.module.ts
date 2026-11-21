import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { NestRateLimitGuard, NestRateLimiter } from '../../common/security/nestjs-rate-limiter';
import { UserWriteRateLimiter } from '../../common/security/user-write-rate-limiter';

@Global()
@Module({
  imports: [ThrottlerModule.forRoot([{ name: 'hurtz', ttl: 60_000, limit: 120 }])],
  providers: [
    NestRateLimiter,
    UserWriteRateLimiter,
    NestRateLimitGuard,
    { provide: APP_GUARD, useExisting: NestRateLimitGuard },
  ],
  exports: [NestRateLimiter, UserWriteRateLimiter],
})
export class RateLimitsModule {}
