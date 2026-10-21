import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response } from 'express';

import { createRateLimitMiddleware } from './rate-limit';
import { FixedWindowRateLimiter } from './rate-limit-test-helper';

@Module({})
class TestModule {}

describe('rate limiting over HTTP', () => {
  let app: NestExpressApplication;
  let url = '';
  before(async () => {
    app = await NestFactory.create<NestExpressApplication>(TestModule, { logger: false });
    // Test-only simulated proxy for requests with independently chosen source IPs.
    app.set('trust proxy', 'loopback');
    app.useBodyParser('json');
    app.useBodyParser('urlencoded', { extended: false });
    app.use(
      createRateLimitMiddleware(
        [
          { method: 'POST', path: '/api/auth/login', limit: 3, windowMs: 60_000 },
          { method: 'POST', path: '/oauth/consent', limit: 3, windowMs: 60_000 },
        ],
        new FixedWindowRateLimiter(),
      ),
    );
    app.use((_request: Request, response: Response) => {
      response.status(204).end();
    });
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  });
  after(async () => {
    if (app) await app.close();
  });

  async function attempt(
    path: string,
    ip: string,
    email: string,
    form = false,
  ): Promise<globalThis.Response> {
    return fetch(url + path, {
      method: 'POST',
      headers: {
        'x-forwarded-for': ip,
        'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json',
      },
      body: form
        ? new URLSearchParams({ email, password: 'password' }).toString()
        : JSON.stringify({ email, password: 'password' }),
    });
  }

  it('returns 429 and Retry-After, covers routing variations and does not extend the block', async (t) => {
    let now = 1000;
    t.mock.method(Date, 'now', () => now);
    for (let call = 0; call < 3; call++) {
      assert.equal((await attempt('/API/AUTH/LOGIN/', '192.0.2.1', 'one@example.com')).status, 204);
    }
    const blocked = await attempt('/api/auth/login', '192.0.2.1', 'other@example.com');
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers.get('retry-after'), '60');
    assert.match(blocked.headers.get('content-type') ?? '', /application\/problem\+json/);
    await blocked.arrayBuffer();
    now += 60_000;
    assert.equal((await attempt('/api/auth/login', '192.0.2.1', 'one@example.com')).status, 204);
  });

  it('fails closed when the shared limiter cannot read storage', async () => {
    const isolated = await NestFactory.create<NestExpressApplication>(TestModule, {
      logger: false,
    });
    let reachedHandler = false;
    isolated.use(
      createRateLimitMiddleware([{ method: 'GET', path: '/limited', limit: 1, windowMs: 60000 }], {
        consume: async () => {
          throw new Error('Storage unavailable');
        },
      }),
    );
    isolated.use((_request: Request, response: Response) => {
      reachedHandler = true;
      response.status(204).end();
    });
    try {
      await isolated.listen(0, '127.0.0.1');
      const response = await fetch((await isolated.getUrl()) + '/limited');
      assert.equal(response.status, 503);
      assert.equal(response.headers.get('retry-after'), '1');
      await response.arrayBuffer();
      assert.equal(reachedHandler, false);
    } finally {
      await isolated.close();
    }
  });

  it('combines account attempts across IPs, casing, JSON login and OAuth form submissions', async () => {
    for (let call = 0; call < 40; call++) {
      const isOAuth = call % 2 === 0;
      const response = await attempt(
        isOAuth ? '/oauth/consent' : '/api/auth/login',
        `198.51.100.${call + 1}`,
        isOAuth ? ' Shared@Example.COM ' : 'shared@example.com',
        isOAuth,
      );
      assert.equal(response.status, 204);
    }
    const blocked = await attempt('/api/auth/login', '203.0.113.1', 'shared@example.com');
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get('retry-after')) > 0);
    await blocked.arrayBuffer();
    assert.equal(
      (await attempt('/api/auth/login', '203.0.113.2', 'unrelated@example.com')).status,
      204,
    );
  });
});
