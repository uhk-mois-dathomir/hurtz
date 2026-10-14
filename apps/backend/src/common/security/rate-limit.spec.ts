import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { FixedWindowRateLimiter, findMatchingRule, type RateLimitRule } from './rate-limit';

const loginRule: RateLimitRule = {
  method: 'POST',
  path: '/api/auth/login',
  limit: 3,
  windowMs: 60_000,
};

describe('credential rate limiting', () => {
  it('allows attempts up to the configured limit', () => {
    const limiter = new FixedWindowRateLimiter();

    for (let attempt = 0; attempt < loginRule.limit; attempt += 1) {
      assert.deepEqual(limiter.consume('client-a', loginRule, 1000), { status: 'allowed' });
    }
  });

  it('throttles the attempt after the limit with a positive retry delay', () => {
    const limiter = new FixedWindowRateLimiter();
    for (let attempt = 0; attempt < loginRule.limit; attempt += 1) {
      limiter.consume('client-a', loginRule, 1000);
    }

    const decision = limiter.consume('client-a', loginRule, 1000);
    assert.equal(decision.status, 'throttled');
    assert.ok(decision.status === 'throttled' && decision.retryAfterSeconds === 60);
  });

  it('keeps separate budgets per client so one attacker cannot lock others out', () => {
    const limiter = new FixedWindowRateLimiter();
    for (let attempt = 0; attempt < loginRule.limit; attempt += 1) {
      limiter.consume('client-a', loginRule, 1000);
    }

    assert.equal(limiter.consume('client-a', loginRule, 1000).status, 'throttled');
    assert.equal(limiter.consume('client-b', loginRule, 1000).status, 'allowed');
  });

  it('starts a fresh window once the previous one has elapsed', () => {
    const limiter = new FixedWindowRateLimiter();
    for (let attempt = 0; attempt < loginRule.limit; attempt += 1) {
      limiter.consume('client-a', loginRule, 1000);
    }
    assert.equal(limiter.consume('client-a', loginRule, 1000).status, 'throttled');

    assert.equal(
      limiter.consume('client-a', loginRule, 1000 + loginRule.windowMs).status,
      'allowed',
    );
  });

  it('counts each rule independently for the same client', () => {
    const limiter = new FixedWindowRateLimiter();
    const registerRule: RateLimitRule = { ...loginRule, path: '/api/auth/register', limit: 1 };

    assert.equal(limiter.consume('a /api/auth/register', registerRule, 1000).status, 'allowed');
    assert.equal(limiter.consume('a /api/auth/register', registerRule, 1000).status, 'throttled');
    assert.equal(limiter.consume('a /api/auth/login', loginRule, 1000).status, 'allowed');
  });

  it('matches only the exact method and path of a protected endpoint', () => {
    const rules = [loginRule];

    assert.equal(findMatchingRule(rules, 'POST', '/api/auth/login'), loginRule);
    assert.equal(findMatchingRule(rules, 'GET', '/api/auth/login'), null);
    assert.equal(findMatchingRule(rules, 'POST', '/api/auth/login/extra'), null);
    assert.equal(findMatchingRule(rules, 'POST', '/api/vehicles'), null);
  });
});
