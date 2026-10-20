import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  credentialAccountKey,
  findMatchingRule,
  type RateLimitRule,
} from './rate-limit';
import { FixedWindowRateLimiter } from './rate-limit-test-helper';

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

  it('bounds memory without evicting live budgets when addresses rotate', () => {
    const limiter = new FixedWindowRateLimiter();
    const rule = { ...loginRule, limit: 1 };
    for (let client = 0; client < 20_000; client++) {
      assert.equal(limiter.consume(`client-${client}`, rule, 1000).status, 'allowed');
    }
    assert.equal(limiter.consume('new-client', rule, 1000).status, 'throttled');
    assert.equal(limiter.consume('client-0', rule, 1000).status, 'throttled');
    assert.equal(limiter.consume('new-client', rule, 61_000).status, 'allowed');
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

  it('covers route casing, trailing slashes, HEAD and public detail endpoints', () => {
    const publicRule: RateLimitRule = {
      ...loginRule,
      method: 'GET',
      path: '/api/vehicles',
      includeChildren: true,
    };
    assert.equal(findMatchingRule([loginRule], 'POST', '/API/AUTH/LOGIN/'), loginRule);
    assert.equal(findMatchingRule([publicRule], 'HEAD', '/API/VEHICLES/id/images/'), publicRule);
    assert.equal(findMatchingRule([publicRule], 'GET', '/api/vehicles-other'), null);
  });

  it('shares the normalized account budget between login and OAuth without retaining email', () => {
    const login = credentialAccountKey({
      method: 'POST',
      path: '/api/auth/login',
      body: { email: ' User@Example.COM ' },
    });
    const oauth = credentialAccountKey({
      method: 'POST',
      path: '/OAUTH/CONSENT/',
      body: { email: 'user@example.com' },
    });
    assert.ok(login);
    assert.equal(login, oauth);
    assert.ok(!login.includes('user@example.com'));
    assert.notEqual(
      login,
      credentialAccountKey({
        method: 'POST',
        path: '/api/auth/login',
        body: { email: 'other@example.com' },
      }),
    );
    for (const body of [null, {}, { email: [] }, { email: ' ' }, { email: 'a'.repeat(255) }]) {
      assert.equal(credentialAccountKey({ method: 'POST', path: '/api/auth/login', body }), null);
    }
  });
});
