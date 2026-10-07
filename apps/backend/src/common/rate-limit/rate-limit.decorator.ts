import { SetMetadata } from '@nestjs/common';

export interface RateLimitOptions {
  readonly limit: number;
  readonly windowMs: number;
  readonly scope: string;
}

export const RATE_LIMIT_METADATA_KEY = 'hurtz:rate-limit';

export const RateLimit = (options: RateLimitOptions) =>
  SetMetadata(RATE_LIMIT_METADATA_KEY, options);
