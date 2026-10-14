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
