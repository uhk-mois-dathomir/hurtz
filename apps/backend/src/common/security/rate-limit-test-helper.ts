import type { RateLimitRule, RateLimitDecision } from './rate-limit';
interface CounterWindow {
  count: number;
  resetAt: number;
}

// Memory is bounded for rotating source addresses. Never evict live windows:
// otherwise cycling enough addresses/accounts would reset an attacker's budget.
const MAX_TRACKED_COUNTERS = 20_000;
const CLEANUP_INTERVAL_MS = 1000;
const MILLISECONDS_PER_SECOND = 1000;

export class FixedWindowRateLimiter {
  private readonly counters = new Map<string, CounterWindow>();
  private nextCleanupAt = 0;

  consume(key: string, rule: RateLimitRule, now = Date.now()): RateLimitDecision {
    const existing = this.counters.get(key);
    if (existing === undefined || existing.resetAt <= now) {
      this.pruneExpired(now);
      if (existing === undefined && this.counters.size >= MAX_TRACKED_COUNTERS) {
        return { status: 'throttled', retryAfterSeconds: 1 };
      }
      this.counters.set(key, { count: 1, resetAt: now + rule.windowMs });
      return { status: 'allowed' };
    }

    if (existing.count >= rule.limit) {
      return {
        status: 'throttled',
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((existing.resetAt - now) / MILLISECONDS_PER_SECOND),
        ),
      };
    }

    existing.count += 1;
    return { status: 'allowed' };
  }

  private pruneExpired(now: number): void {
    if (now < this.nextCleanupAt) return;
    this.nextCleanupAt = now + CLEANUP_INTERVAL_MS;
    for (const [key, window] of this.counters) {
      if (window.resetAt <= now) this.counters.delete(key);
    }
  }
}

