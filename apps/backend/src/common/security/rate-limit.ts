import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Limits are evaluated before controllers, including directly registered OAuth routes.
 */
export interface RateLimitRule {
  readonly method: string;
  readonly path: string;
  readonly limit: number;
  readonly windowMs: number;
  readonly includeChildren?: boolean;
}

export type RateLimitDecision =
  | { readonly status: 'allowed' }
  | { readonly status: 'throttled'; readonly retryAfterSeconds: number };

export interface RateLimiter {
  consume(
    key: string,
    rule: RateLimitRule,
    now?: number,
  ): RateLimitDecision | Promise<RateLimitDecision>;
}

interface CounterWindow {
  count: number;
  resetAt: number;
}

// Memory is bounded for rotating source addresses. Never evict live windows:
// otherwise cycling enough addresses/accounts would reset an attacker's budget.
const MAX_TRACKED_COUNTERS = 20_000;
const CLEANUP_INTERVAL_MS = 1000;
const MILLISECONDS_PER_SECOND = 1000;
const UNKNOWN_CLIENT = 'unknown';

export class FixedWindowRateLimiter {
  private readonly counters = new Map<string, CounterWindow>();
  private nextCleanupAt = 0;

  consume(key: string, rule: RateLimitRule, now: number): RateLimitDecision {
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

export function findMatchingRule(
  rules: readonly RateLimitRule[],
  method: string,
  path: string,
): RateLimitRule | null {
  // Match Express's default case-insensitive, non-strict routing as well.
  const normalized = path.toLowerCase().replace(/\/+$/, '');
  const matchedMethod = method === 'HEAD' ? 'GET' : method;
  return (
    rules.find(
      (rule) =>
        rule.method === matchedMethod &&
        (rule.path === normalized ||
          (rule.includeChildren && normalized.startsWith(`${rule.path}/`))),
    ) ?? null
  );
}

const ACCOUNT_RULE: RateLimitRule = {
  method: 'POST',
  path: 'credential-account',
  limit: 40,
  windowMs: 5 * 60_000,
};

export function credentialAccountKey(
  request: Pick<Request, 'method' | 'path' | 'body'>,
): string | null {
  const path = request.path.toLowerCase().replace(/\/+$/, '');
  if (request.method !== 'POST' || !['/api/auth/login', '/oauth/consent'].includes(path))
    return null;
  const body: unknown = request.body;
  if (
    typeof body !== 'object' ||
    body === null ||
    !('email' in body) ||
    typeof body.email !== 'string'
  )
    return null;
  const email = body.email.trim().toLowerCase();
  if (!email || email.length > 254) return null;
  // Avoid retaining email addresses in the limiter store.
  return `account:${createHash('sha256').update(email).digest('hex')}`;
}

export function createRateLimitMiddleware(
  rules: readonly RateLimitRule[],
  limiter: RateLimiter = new FixedWindowRateLimiter(),
): (request: Request, response: Response, next: NextFunction) => void {
  return (request, response, next) => {
    void handle(request, response, next).catch(() => {
      response.setHeader('retry-after', 1);
      response.status(503).type('application/problem+json').json({
        type: 'about:blank',
        title: 'Service unavailable',
        status: 503,
        detail: 'Rate limiting is temporarily unavailable',
        instance: request.originalUrl,
        requestId: request.requestId,
      });
    });
  };

  async function handle(request: Request, response: Response, next: NextFunction): Promise<void> {
    const rule = findMatchingRule(rules, request.method, request.path);
    if (rule === null) {
      next();
      return;
    }

    // request.ip honours the configured trust proxy setting; an absent address
    // shares one conservative bucket rather than bypassing the limit entirely.
    const client = request.ip ?? UNKNOWN_CLIENT;
    let decision = await limiter.consume(`${rule.method} ${rule.path} ${client}`, rule, Date.now());
    const accountKey = credentialAccountKey(request);
    if (decision.status === 'allowed' && accountKey !== null) {
      decision = await limiter.consume(accountKey, ACCOUNT_RULE, Date.now());
    }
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
  }
}
