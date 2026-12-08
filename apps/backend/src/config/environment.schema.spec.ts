import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { environmentSchema } from './environment.schema';

describe('production environment validation', () => {
  it('rejects insecure cookie and example passwords in production', () => {
    const result = environmentSchema.safeParse({ NODE_ENV: 'production' });
    assert.equal(result.success, false);
    if (!result.success) {
      assert.ok(result.error.issues.some((issue) => issue.path.includes('AUTH_COOKIE_SECURE')));
      assert.ok(result.error.issues.some((issue) => issue.path.includes('DB_PASSWORD')));
    }
  });

  it('allows local development defaults', () => {
    assert.equal(environmentSchema.safeParse({}).success, true);
  });

  it('rejects invalid allowed origins and weak production database passwords', () => {
    assert.equal(environmentSchema.safeParse({ CORS_ORIGIN: '*' }).success, false);
    assert.equal(
      environmentSchema.safeParse({ CORS_ORIGIN: 'https://hurtz.example/evil' }).success,
      false,
    );
    assert.equal(
      environmentSchema.safeParse({
        NODE_ENV: 'production',
        AUTH_COOKIE_SECURE: 'true',
        DB_PASSWORD: 'a-safe-unique-password',
      }).success,
      true,
    );
    assert.equal(
      environmentSchema.safeParse({
        NODE_ENV: 'production',
        AUTH_COOKIE_SECURE: 'true',
        DB_PASSWORD: 'hurtz-local-only-change-before-deploy',
      }).success,
      false,
    );
  });

  it('rejects an invalid business time zone before startup', () => {
    assert.equal(
      environmentSchema.safeParse({ BUSINESS_TIME_ZONE: 'Invalid/Zone' }).success,
      false,
    );
    assert.equal(
      environmentSchema.safeParse({ BUSINESS_TIME_ZONE: 'Europe/Prague' }).success,
      true,
    );
  });
});

describe('database and proxy configuration', () => {
  it('validates SQL timeout ordering and bounds', () => {
    const defaults = environmentSchema.parse({});
    assert.equal(defaults.DB_LOCK_TIMEOUT_MS, 3000);
    assert.equal(defaults.DB_STATEMENT_TIMEOUT_MS, 15000);
    for (const input of [
      { DB_LOCK_TIMEOUT_MS: 0 },
      { DB_STATEMENT_TIMEOUT_MS: -1 },
      { DB_SLOW_QUERY_MS: 0 },
      { DB_LOCK_TIMEOUT_MS: 15000, DB_STATEMENT_TIMEOUT_MS: 15000 },
    ])
      assert.equal(environmentSchema.safeParse(input).success, false);
  });

  it('accepts explicit proxy addresses and rejects broad invalid configuration', () => {
    assert.equal(
      environmentSchema.parse({ TRUST_PROXY_ADDRESSES: '127.0.0.1/32, ::1/128,10.0.0.1' })
        .TRUST_PROXY_ADDRESSES,
      '127.0.0.1/32, ::1/128,10.0.0.1',
    );
    for (const value of [
      'true',
      '*',
      '',
      '127.0.0.1/33',
      '::1/129',
      '127.0.0.1/-1',
      '127.0.0.1,',
    ]) {
      assert.equal(environmentSchema.safeParse({ TRUST_PROXY_ADDRESSES: value }).success, false);
    }
  });

  it('accepts only Stripe test-mode credentials', () => {
    const parsed = environmentSchema.parse({
      STRIPE_SECRET_KEY: 'sk_test_51Abc',
      STRIPE_WEBHOOK_SECRET: 'whsec_abc123',
    });
    assert.equal(parsed.STRIPE_SECRET_KEY, 'sk_test_51Abc');
    assert.equal(parsed.STRIPE_API_BASE_URL, 'https://api.stripe.com');
    assert.equal(environmentSchema.parse({}).STRIPE_SECRET_KEY, undefined);
    for (const input of [
      { STRIPE_SECRET_KEY: 'sk_live_51Abc' },
      { STRIPE_SECRET_KEY: 'pk_test_51Abc' },
      { STRIPE_WEBHOOK_SECRET: 'whsec_abc123' },
      { STRIPE_SECRET_KEY: 'sk_test_51Abc', STRIPE_WEBHOOK_SECRET: 'secret' },
    ])
      assert.equal(environmentSchema.safeParse(input).success, false);
  });
});
