import { HttpException, HttpStatus, Injectable } from '@nestjs/common';

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

@Injectable()
export class RateLimitService {
  private readonly buckets = new Map<string, RateLimitBucket>();
  private operations = 0;

  consume(
    key: string,
    limit: number,
    windowMs: number,
    now = Date.now(),
  ): void {
    const bucket = this.buckets.get(key);

    if (bucket === undefined || bucket.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      this.cleanupOccasionally(now);
      return;
    }

    if (bucket.count >= limit) {
      throw new HttpException('Too many requests', HttpStatus.TOO_MANY_REQUESTS);
    }

    bucket.count += 1;
    this.cleanupOccasionally(now);
  }

  private cleanupOccasionally(now: number): void {
    this.operations += 1;
    if (this.operations % 100 !== 0) {
      return;
    }

    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) {
        this.buckets.delete(key);
      }
    }
  }
}
