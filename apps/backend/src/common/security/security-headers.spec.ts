import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response } from 'express';

import { createSecurityHeadersMiddleware } from './security-headers';

@Module({})
class TestModule {}

describe('security headers over HTTP', () => {
  for (const isSecure of [false, true]) {
    it(`preserves header policies with secure cookies ${isSecure}`, async () => {
      const app = await NestFactory.create<NestExpressApplication>(TestModule, { logger: false });
      app.use(createSecurityHeadersMiddleware(isSecure));
      app.useBodyParser('json');
      app.use((request: Request, response: Response) => {
        if (request.path === '/oauth') {
          response.setHeader('content-security-policy', "default-src 'none'; form-action 'self'");
        }
        response.status(200).end();
      });
      try {
        await app.listen(0, '127.0.0.1');
        const url = await app.getUrl();
        for (const path of ['/', '/oauth']) {
          const response = await fetch(url + path);
          assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
          assert.equal(response.headers.get('x-frame-options'), 'DENY');
          assert.equal(response.headers.get('referrer-policy'), 'same-origin');
          assert.equal(response.headers.get('cross-origin-opener-policy'), 'same-origin');
          assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin');
          assert.equal(response.headers.get('x-powered-by'), null);
          assert.equal(
            response.headers.get('strict-transport-security'),
            isSecure ? 'max-age=31536000; includeSubDomains' : null,
          );
          assert.equal(
            response.headers.get('content-security-policy'),
            path === '/oauth' ? "default-src 'none'; form-action 'self'" : null,
          );
          await response.arrayBuffer();
        }
        const malformed = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{',
        });
        assert.equal(malformed.status, 400);
        assert.equal(malformed.headers.get('x-content-type-options'), 'nosniff');
        await malformed.arrayBuffer();
      } finally {
        await app.close();
      }
    });
  }
});
