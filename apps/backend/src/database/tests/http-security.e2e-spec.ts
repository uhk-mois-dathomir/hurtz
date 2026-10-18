import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, it } from 'node:test';
import type { INestApplication } from '@nestjs/common';

import { bootstrap } from '../../main';
import { assertSafeE2eDatabase } from './test-database.guard';

describe('HTTP security defaults and public endpoint budgets', () => {
  let app: INestApplication | undefined;
  let url = '';
  before(async () => {
    assertSafeE2eDatabase();
    app = await bootstrap({ port: 0, host: '127.0.0.1' });
    url = await app.getUrl();
  });
  after(async () => {
    if (app) await app.close();
  });

  it('does not cache private API responses or errors', async () => {
    for (const path of ['/api/auth/me', '/api/fleet', '/api/reservations', '/mcp']) {
      const response = await fetch(url + path);
      assert.equal(response.status, 401);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      await response.arrayBuffer();
    }
    const signup = await fetch(url + '/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Security Test',
        email: `${randomUUID()}@example.com`,
        password: 'test-password-12345',
      }),
    });
    assert.equal(signup.status, 201);
    assert.equal(signup.headers.get('cache-control'), 'no-store');
    const cookie = signup.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    await signup.arrayBuffer();
    for (const path of ['/api/auth/me', '/api/reservations']) {
      const response: globalThis.Response = await fetch(url + path, { headers: { cookie } });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      await response.arrayBuffer();
    }
  });

  it('limits each public endpoint, including HEAD, casing, slashes and query variations', async () => {
    for (const endpoint of [
      { path: '/api/weather/forecast', method: 'GET', limit: 30 },
      { path: '/API/RESERVATIONS/QUOTE/', method: 'POST', limit: 30 },
      { path: '/api/reservations/availability', method: 'GET', limit: 60 },
      { path: '/API/VEHICLES/', method: 'HEAD', limit: 120 },
    ]) {
      for (let call = 0; call < endpoint.limit; call++) {
        const response = await fetch(`${url}${endpoint.path}?variation=${call}`, {
          method: endpoint.method,
          ...(endpoint.method === 'POST'
            ? { headers: { 'content-type': 'application/json' }, body: '{}' }
            : {}),
        });
        assert.notEqual(response.status, 429);
        assert.ok(response.status < 500);
        await response.arrayBuffer();
      }
      const response = await fetch(url + endpoint.path, { method: endpoint.method });
      assert.equal(response.status, 429, endpoint.path);
      assert.ok(Number(response.headers.get('retry-after')) > 0);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      await response.arrayBuffer();
    }
  });
});
