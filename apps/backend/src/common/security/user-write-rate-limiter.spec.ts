import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { FixedWindowRateLimiter } from './rate-limit-test-helper';
import { UserWriteRateLimiter, WriteRateLimitException } from './user-write-rate-limiter';

describe('reservation write budget', () => {
  it('isolates customers, bounds attempts and allows writes when the window expires', async () => {
    const limiter = new UserWriteRateLimiter(new FixedWindowRateLimiter());
    for (let count = 0; count < 30; count += 1) await limiter.assertAllowed('customer-a', 1000);
    await assert.rejects(
      () => limiter.assertAllowed('customer-a', 2000),
      (error: unknown) => {
        assert.ok(error instanceof WriteRateLimitException);
        assert.equal(error.getStatus(), 429);
        assert.equal(error.retryAfterSeconds, 59);
        return true;
      },
    );
    await assert.doesNotReject(() => limiter.assertAllowed('customer-b', 2000));
    await assert.doesNotReject(() => limiter.assertAllowed('customer-a', 61000));
  });
});
