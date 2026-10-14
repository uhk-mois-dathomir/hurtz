import type { NextFunction, Request, Response } from 'express';

/**
 * Fixed-window limiter for credential and client-registration endpoints.
 * State is per process: with several replicas the effective budget is
 * `limit * replicas`, so size the rules for the smallest useful ceiling.
 */
export interface RateLimitRule {
  readonly method: string;
  readonly path: string;
  readonly limit: number;
  readonly windowMs: number;
}

export type RateLimitDecision =
  | { readonly status: 'allowed' }
  | { readonly status: 'throttled'; readonly retryAfterSeconds: number };

interface CounterWindow {
  count: number;
  resetAt: number;
}

// Bounds memory for an attacker rotating source addresses. Once reached, the
// oldest windows are dropped: an evicted client simply starts a fresh window.
const MAX_TRACKED_COUNTERS = 20_000;
const MILLISECONDS_PER_SECOND = 1000;
const UNKNOWN_CLIENT = 'unknown';

export class FixedWindowRateLimiter {
  private readonly counters = new Map<string, CounterWindow>();

  consume(key: string, rule: RateLimitRule, now: number): RateLimitDecision {
    const existing = this.counters.get(key);
    if (existing === undefined || existing.resetAt <= now) {
      this.pruneExpired(now);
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
    // Refresh insertion order so active clients survive eviction.
    this.counters.delete(key);
    this.counters.set(key, existing);
    return { status: 'allowed' };
  }

  private pruneExpired(now: number): void {
    for (const [key, window] of this.counters) {
      if (window.resetAt <= now) this.counters.delete(key);
    }
    while (this.counters.size >= MAX_TRACKED_COUNTERS) {
      const oldest = this.counters.keys().next();
      if (oldest.done === true) return;
      this.counters.delete(oldest.value);
    }
  }
}

export function findMatchingRule(
  rules: readonly RateLimitRule[],
  method: string,
  path: string,
): RateLimitRule | null {
  return rules.find((rule) => rule.method === method && rule.path === path) ?? null;
}

export function createRateLimitMiddleware(
  rules: readonly RateLimitRule[],
  limiter = new FixedWindowRateLimiter(),
): (request: Request, response: Response, next: NextFunction) => void {
  return (request, response, next) => {
    const rule = findMatchingRule(rules, request.method, request.path);
    if (rule === null) {
      next();
      return;
    }

    // request.ip honours the configured trust proxy setting; an absent address
    // shares one conservative bucket rather than bypassing the limit entirely.
    const client = request.ip ?? UNKNOWN_CLIENT;
    const decision = limiter.consume(`${rule.method} ${rule.path} ${client}`, rule, Date.now());
    if (decision.status === 'allowed') {
      next();
      return;
    }

    response.setHeader('retry-after', decision.retryAfterSeconds);
    response.status(429).type('application/problem+json').json({
      type: 'about:blank',
      title: 'Request failed',
      status: 429,
      detail: 'Too many attempts. Please wait before trying again.',
      instance: request.originalUrl,
      requestId: request.requestId,
    });
  };
}
