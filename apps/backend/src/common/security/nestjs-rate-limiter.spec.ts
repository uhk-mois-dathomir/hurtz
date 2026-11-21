import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { Controller, HttpCode, Module, Post } from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ThrottlerModule } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import { ProblemDetailsFilter } from '../filters/problem-details.filter';
import { NestRateLimitGuard, NestRateLimiter } from './nestjs-rate-limiter';
import { createRateLimitMiddleware, type RateLimitRule } from './rate-limit';

@Controller('api/auth')
class TestAuthController {
  @Post('login')
  @HttpCode(204)
  login(): void {}
}

@Module({
  imports: [ThrottlerModule.forRoot([{ name: 'hurtz', ttl: 60_000, limit: 120 }])],
  controllers: [TestAuthController],
  providers: [
    NestRateLimiter,
    NestRateLimitGuard,
    { provide: APP_GUARD, useExisting: NestRateLimitGuard },
  ],
})
class RealLimiterTestModule {}

describe('NestJS throttler integration', () => {
  let app: NestExpressApplication;
  let baseUrl: string;
  let limiter: NestRateLimiter;

  before(async () => {
    app = await NestFactory.create<NestExpressApplication>(RealLimiterTestModule, {
      logger: false,
    });
    app.useBodyParser('json');
    limiter = app.get(NestRateLimiter);
    // The real application registers OAuth directly in Express before Nest controllers.
    app.use(
      createRateLimitMiddleware(
        [{ method: 'POST', path: '/oauth/consent', limit: 2, windowMs: 2_000 }],
        limiter,
      ),
    );
    app
      .getHttpAdapter()
      .getInstance()
      .post('/oauth/consent', (_request: Request, response: Response) =>
        response.status(204).end(),
      );
    app.useGlobalFilters(new ProblemDetailsFilter());
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  after(async () => {
    if (app !== undefined) await app.close();
  });

  it('blocks excess hits using the real NestJS storage and permits requests after expiry', async () => {
    const rule: RateLimitRule = {
      method: 'POST',
      path: '/test/storage',
      limit: 2,
      windowMs: 400,
    };
    assert.deepEqual(await limiter.consume('storage-test', rule), { status: 'allowed' });
    assert.deepEqual(await limiter.consume('storage-test', rule), { status: 'allowed' });
    const blocked = await limiter.consume('storage-test', rule);
    assert.equal(blocked.status, 'throttled');
    assert.ok(blocked.status === 'throttled' && blocked.retryAfterSeconds > 0);
    assert.equal((await limiter.consume('storage-test', rule)).status, 'throttled');
    await new Promise((resolve) => setTimeout(resolve, 550));
    assert.equal((await limiter.consume('storage-test', rule)).status, 'allowed');
  });

  it('uses the global Nest guard to reject excess REST login requests with Retry-After', async () => {
    for (let index = 0; index < 20; index++) {
      const response = await fetch(baseUrl + '/api/auth/login', { method: 'POST' });
      assert.equal(response.status, 204);
    }
    for (let index = 0; index < 2; index++) {
      const response = await fetch(baseUrl + '/api/auth/login', { method: 'POST' });
      assert.equal(response.status, 429);
      assert.ok(Number(response.headers.get('retry-after')) > 0);
      assert.match(response.headers.get('content-type') ?? '', /application\/problem\+json/);
      await response.arrayBuffer();
    }
  });

  it('reuses that storage for raw Express OAuth middleware', async () => {
    for (let index = 0; index < 2; index++) {
      const response = await fetch(baseUrl + '/oauth/consent', { method: 'POST' });
      assert.equal(response.status, 204);
    }
    for (let index = 0; index < 2; index++) {
      const response = await fetch(baseUrl + '/oauth/consent', { method: 'POST' });
      assert.equal(response.status, 429);
      assert.ok(Number(response.headers.get('retry-after')) > 0);
      await response.arrayBuffer();
    }
  });

  it('fails closed with 503 on a Nest guard storage failure', async (t) => {
    const storageFailure = t.mock.method(limiter, 'consume', async () => {
      throw new Error('Storage unavailable');
    });
    try {
      const response = await fetch(baseUrl + '/api/auth/login', { method: 'POST' });
      assert.equal(response.status, 503);
      await response.arrayBuffer();
    } finally {
      storageFailure.mock.restore();
    }
  });
});
