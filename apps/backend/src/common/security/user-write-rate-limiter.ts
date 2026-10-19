import { HttpException, HttpStatus } from '@nestjs/common';

import { FixedWindowRateLimiter, type RateLimitRule, type RateLimiter } from './rate-limit';

const RESERVATION_WRITE_RULE: RateLimitRule = {
  method: 'WRITE',
  path: 'reservations',
  limit: 30,
  windowMs: 60_000,
};

export class WriteRateLimitException extends HttpException {
  constructor(readonly retryAfterSeconds: number) {
    super(
      'Too many reservation changes. Please wait before trying again.',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

/** Share the account budget across REST and MCP, including unsuccessful attempts. */
export class UserWriteRateLimiter {
  constructor(private readonly limiter: RateLimiter = new FixedWindowRateLimiter()) {}

  async assertAllowed(userId: string, now = Date.now()): Promise<void> {
    const decision = await this.limiter.consume(userId, RESERVATION_WRITE_RULE, now);
    if (decision.status === 'throttled') {
      throw new WriteRateLimitException(decision.retryAfterSeconds);
    }
  }
}
