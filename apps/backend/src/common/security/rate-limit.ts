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

const MINUTE_MS = 60_000;
export const PUBLIC_RATE_LIMIT_RULES: readonly RateLimitRule[] = [
  { method: 'GET', path: '/api/weather', includeChildren: true, limit: 30, windowMs: MINUTE_MS },
  { method: 'POST', path: '/api/reservations/quote', limit: 30, windowMs: MINUTE_MS },
  { method: 'GET', path: '/api/reservations/availability', limit: 60, windowMs: MINUTE_MS },
  { method: 'GET', path: '/api/vehicles', includeChildren: true, limit: 120, windowMs: MINUTE_MS },
  { method: 'GET', path: '/api/branches', includeChildren: true, limit: 120, windowMs: MINUTE_MS },
  { method: 'POST', path: '/api/auth/login', limit: 20, windowMs: 5 * MINUTE_MS },
  { method: 'POST', path: '/api/auth/register', limit: 30, windowMs: 15 * MINUTE_MS },
  { method: 'POST', path: '/api/auth/change-password', limit: 20, windowMs: 15 * MINUTE_MS },
  // Consent accepts Hurtz credentials, so it needs the same budget as login.
  { method: 'POST', path: '/oauth/consent', limit: 20, windowMs: 5 * MINUTE_MS },
  { method: 'POST', path: '/oauth/register-account', limit: 30, windowMs: 15 * MINUTE_MS },
  // Open dynamic client registration is unauthenticated by design (RFC 7591).
  { method: 'POST', path: '/oauth/register', limit: 20, windowMs: 60 * MINUTE_MS },
  { method: 'POST', path: '/oauth/token', limit: 120, windowMs: 5 * MINUTE_MS },
  // AI hosts can share an egress IP. This coarse ceiling allows bursts and
  // handshakes; actual MCP tool calls have separate per-account budgets.
  { method: 'POST', path: '/mcp', limit: 1200, windowMs: MINUTE_MS },
  { method: 'GET', path: '/mcp', limit: 1200, windowMs: MINUTE_MS },
  { method: 'DELETE', path: '/mcp', limit: 1200, windowMs: MINUTE_MS },
];

export async function checkRateLimit(
  request: Pick<Request, 'method' | 'path' | 'body' | 'ip'>,
  rules: readonly RateLimitRule[],
  limiter: RateLimiter,
): Promise<RateLimitDecision | null> {
  const rule = findMatchingRule(rules, request.method, request.path);
  if (rule === null) return null;
  const client = request.ip ?? 'unknown';
  let decision = await limiter.consume(`${rule.method} ${rule.path} ${client}`, rule);
  const accountKey = credentialAccountKey(request);
  if (decision.status === 'allowed' && accountKey !== null)
    decision = await limiter.consume(accountKey, ACCOUNT_RULE);
  return decision;
}

export function createRateLimitMiddleware(
  rules: readonly RateLimitRule[],
  limiter: RateLimiter,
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
    const decision = await checkRateLimit(request, rules, limiter);
    if (decision === null) {
      next();
      return;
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
