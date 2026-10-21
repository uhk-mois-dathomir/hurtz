import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isAllowedRequestOrigin, parseAllowedOrigins } from './origin-policy';

const allowed = parseAllowedOrigins('http://localhost:5173,https://hurtz.example');

describe('request Origin protection', () => {
  it('validates exact configured origins and rejects paths and wildcard configuration', () => {
    assert.deepEqual([...allowed], ['http://localhost:5173', 'https://hurtz.example']);
    for (const input of ['*', 'null', 'https://hurtz.example/path', 'https://hurtz.example/', '']) {
      assert.throws(() => parseAllowedOrigins(input));
    }
  });

  it('rejects cross-origin cookie writes, including deceptive hosts and opaque origins', () => {
    for (const origin of [
      'https://evil.example',
      'https://hurtz.example.evil.test',
      'null',
      'https://hurtz.example/',
      'http://hurtz.example',
    ]) {
      assert.equal(
        isAllowedRequestOrigin(
          { method: 'POST', path: '/api/reservations', origin, hasCookies: true },
          allowed,
        ),
        false,
        origin,
      );
    }
    assert.equal(
      isAllowedRequestOrigin(
        {
          method: 'PATCH',
          path: '/api/fleet/id',
          origin: 'https://hurtz.example',
          hasCookies: true,
        },
        allowed,
      ),
      true,
    );
  });

  it('uses Referer when Origin is absent, without accepting sibling or spoofed domains', () => {
    assert.equal(
      isAllowedRequestOrigin(
        {
          method: 'DELETE',
          path: '/api/item',
          referer: 'https://hurtz.example/reservations/12',
          hasCookies: true,
        },
        allowed,
      ),
      true,
    );
    assert.equal(
      isAllowedRequestOrigin(
        {
          method: 'DELETE',
          path: '/api/item',
          referer: 'https://hurtz.example.attacker.test/page',
          hasCookies: true,
        },
        allowed,
      ),
      false,
    );
    assert.equal(
      isAllowedRequestOrigin(
        {
          method: 'POST',
          path: '/api/auth/login',
          origin: 'null',
          referer: 'https://hurtz.example/page',
        },
        allowed,
      ),
      false,
    );
  });

  it('rejects browser requests with no provenance and allows cookie-less CLI requests', () => {
    assert.equal(
      isAllowedRequestOrigin(
        { method: 'POST', path: '/api/auth/logout', hasCookies: true },
        allowed,
      ),
      false,
    );
    assert.equal(
      isAllowedRequestOrigin(
        { method: 'POST', path: '/api/auth/register', fetchSite: 'cross-site' },
        allowed,
      ),
      false,
    );
    assert.equal(
      isAllowedRequestOrigin({ method: 'POST', path: '/api/auth/register' }, allowed),
      true,
    );
    assert.equal(
      isAllowedRequestOrigin(
        { method: 'GET', path: '/api/vehicles', origin: 'https://evil.example' },
        allowed,
      ),
      true,
    );
  });

  it('validates MCP Origin on every request method and supports origin-less external clients', () => {
    for (const method of ['GET', 'POST', 'DELETE', 'OPTIONS']) {
      assert.equal(
        isAllowedRequestOrigin(
          { method, path: '/mcp', origin: 'https://evil.example', hasCookies: true },
          allowed,
        ),
        false,
        method,
      );
      assert.equal(
        isAllowedRequestOrigin(
          { method, path: '/mcp', origin: 'http://localhost:5173', hasCookies: true },
          allowed,
        ),
        true,
        method,
      );
    }
    assert.equal(
      isAllowedRequestOrigin({ method: 'POST', path: '/mcp', hasCookies: true }, allowed),
      true,
    );
    assert.equal(
      isAllowedRequestOrigin(
        { method: 'GET', path: '/mcp', fetchSite: 'cross-site', hasCookies: true },
        allowed,
      ),
      false,
    );
  });
});
