import { createHash } from 'node:crypto';
import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Inject } from '@nestjs/common';
import { getStorageToken, type ThrottlerStorage } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import {
  checkRateLimit,
  PUBLIC_RATE_LIMIT_RULES,
  type RateLimitDecision,
  type RateLimitRule,
  type RateLimiter,
} from './rate-limit';

/** NestJS throttler owns all counters. No PostgreSQL or custom counter store is used. */
@Injectable()
export class NestRateLimiter implements RateLimiter {
  constructor(@Inject(getStorageToken()) private readonly storage: ThrottlerStorage) {}

  async consume(key: string, rule: RateLimitRule): Promise<RateLimitDecision> {
    const hash = createHash('sha256').update(`${rule.method} ${rule.path} ${key}`).digest('hex');
    // A zero block duration immediately releases excess requests in the NestJS store.
    // Block for the rule window; rejected attempts do not extend this duration.
    const result = await this.storage.increment(hash, rule.windowMs, rule.limit, rule.windowMs, 'hurtz');
    return result.isBlocked
      ? { status: 'throttled', retryAfterSeconds: Math.max(1, result.timeToBlockExpire) }
      : { status: 'allowed' };
  }
}

/** Standard NestJS guard for REST; Express OAuth/MCP endpoints use the same storage. */
@Injectable()
export class NestRateLimitGuard implements CanActivate {
  constructor(private readonly limiter: NestRateLimiter) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    let decision: RateLimitDecision | null;
    try {
      decision = await checkRateLimit(request, PUBLIC_RATE_LIMIT_RULES, this.limiter);
    } catch {
      // Fail closed: admission checks must not silently turn into unlimited requests.
      throw new ServiceUnavailableException('Rate limiting is temporarily unavailable');
    }
    if (decision?.status !== 'throttled') return true;
    response.setHeader('retry-after', decision.retryAfterSeconds);
    throw new HttpException('Too many attempts. Please wait before trying again.', HttpStatus.TOO_MANY_REQUESTS);
  }
}
