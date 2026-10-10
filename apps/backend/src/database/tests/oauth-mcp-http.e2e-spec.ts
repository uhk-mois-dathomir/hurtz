import assert from 'node:assert/strict';
import { Server } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { after, before, describe, it } from 'node:test';

import type { INestApplication } from '@nestjs/common';
import { OAuthGrant, OAuthGrantType } from '../../modules/oauth/entities/oauth-grant.entity';
import { OAuthClient } from '../../modules/oauth/entities/oauth-client.entity';
import { OAuthService } from '../../modules/oauth/services/oauth.service';
import { User } from '../../modules/auth/entities/user.entity';
import { bootstrap } from '../../main';
import dataSource from '../data-source';
import { assertSafeE2eDatabase } from './test-database.guard';

const issuer = 'http://127.0.0.1:3000';
const resource = issuer + '/mcp';
const callback = 'http://127.0.0.1:9999/callback';
const password = 'test-correct-horse-battery-staple';
let app: INestApplication;
let url = '';

async function post(path: string, body: Record<string, string>, cookie?: string) {
  return fetch(url + path, {
    method: 'POST',
    headers: {
      origin: issuer,
      'content-type': 'application/x-www-form-urlencoded',
      ...(cookie === undefined ? {} : { cookie }),
    },
    body: new URLSearchParams(body),
    redirect: 'manual',
  });
}

async function registerUser(email: string): Promise<string> {
  const response = await fetch(url + '/api/auth/register', {
    method: 'POST',
    headers: { origin: issuer, 'content-type': 'application/json' },
    body: JSON.stringify({ fullName: email, email, password }),
  });
  assert.equal(response.status, 201);
  const cookie = response.headers.get('set-cookie')?.split(';')[0];
  assert.ok(cookie);
  return cookie;
}

async function newClient() {
  const registered = await fetch(url + '/oauth/register', {
    method: 'POST',
    headers: { origin: issuer, 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'Test MCP client', redirect_uris: [callback] }),
  });
  assert.equal(registered.status, 201);
  const result: unknown = await registered.json();
  assert.ok(result && typeof result === 'object' && 'client_id' in result);
  const clientId = result.client_id;
  assert.equal(typeof clientId, 'string');
  return clientId as string;
}

async function authorize(clientId: string) {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: callback,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource,
    scope: 'mcp:read mcp:write',
    state: 'state-123',
  });
  const response = await fetch(url + '/oauth/authorize?' + params.toString(), {
    redirect: 'manual',
  });
  assert.equal(response.status, 200);
  const html = await response.text();
  const ticket = /name="ticket" value="([A-Za-z0-9_-]{43})"/.exec(html)?.[1];
  assert.ok(ticket);
  return { ticket, verifier, html };
}

async function exchange(clientId: string, code: string, verifier: string) {
  return post('/oauth/token', {
    grant_type: 'authorization_code',
    client_id: clientId,
    code,
    code_verifier: verifier,
    redirect_uri: callback,
    resource,
  });
}

describe('real HTTP OAuth and MCP endpoints', () => {
  before(async () => {
    assertSafeE2eDatabase();
    process.env.CORS_ORIGIN = issuer;
    process.env.MCP_PUBLIC_URL = resource;
    process.env.MCP_OAUTH_ISSUER = issuer;
    process.env.AUTH_COOKIE_SECURE = 'false';
    if (!dataSource.isInitialized) await dataSource.initialize();
    await dataSource.runMigrations();
    // This suite is destructive and must start from isolated, known state.
    await dataSource.query(
      'TRUNCATE TABLE oauth_grants, oauth_clients, reservation_idempotency, ' +
        'vehicle_blocks, audit_logs, auth_sessions, reservations, vehicle_events, ' +
        'vehicles, branches, users RESTART IDENTITY CASCADE',
    );
    app = await bootstrap({ port: 0, host: '127.0.0.1' });
    const server: unknown = app.getHttpServer();
    assert.ok(server instanceof Server);
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    url = 'http://127.0.0.1:' + address.port;
  });

  after(async () => {
    if (app !== undefined) await app.close();
    if (dataSource.isInitialized) await dataSource.destroy();
  });

  it('selects explicitly entered account B instead of cookie account A', async () => {
    const cookieA = await registerUser('oauth-a@example.com');
    await registerUser('oauth-b@example.com');
    const clientId = await newClient();
    const auth = await authorize(clientId);
    const consentPage = await fetch(
      url +
        '/oauth/authorize?' +
        new URLSearchParams({
          response_type: 'code',
          client_id: clientId,
          redirect_uri: callback,
          code_challenge: createHash('sha256').update(auth.verifier).digest('base64url'),
          code_challenge_method: 'S256',
          resource,
        }).toString(),
      { headers: { cookie: cookieA } },
    );
    assert.match(await consentPage.text(), /oauth-a@example.com/);
    const approved = await post(
      '/oauth/consent',
      {
        ticket: auth.ticket,
        approved: 'yes',
        email: 'oauth-b@example.com',
        password,
      },
      cookieA,
    );
    assert.equal(approved.status, 303);
    const redirect = new URL(approved.headers.get('location') ?? '');
    const code = redirect.searchParams.get('code');
    assert.ok(code);
    const token = await exchange(clientId, code, auth.verifier);
    assert.equal(token.status, 200);
    const grant = await dataSource.getRepository(OAuthGrant).findOneByOrFail({
      type: OAuthGrantType.ACCESS,
    });
    const userB = await dataSource.getRepository(User).findOneByOrFail({
      email: 'oauth-b@example.com',
    });
    assert.equal(grant.userId, userB.id);
    const result: unknown = await token.json();
    assert.ok(result && typeof result === 'object' && 'access_token' in result);
    const bearer = result.access_token;
    assert.ok(typeof bearer === 'string');
    const unauthorized = await fetch(url + '/mcp', {
      method: 'POST',
      headers: { origin: issuer, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    assert.equal(unauthorized.status, 401);
    const mcp = await fetch(url + '/mcp', {
      method: 'POST',
      headers: {
        accept: 'application/json, text/event-stream',
        authorization: 'Bearer ' + bearer,
        origin: issuer,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    });
    assert.equal(mcp.status, 200);
    assert.match(await mcp.text(), /search_vehicles/);
  });

  it('revokes previously issued access after revoking its refresh token over HTTP', async () => {
    const clientId = await newClient();
    const cookie = await registerUser('oauth-revoke@example.com');
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const authorization = await fetch(
      url +
        '/oauth/authorize?' +
        new URLSearchParams({
          response_type: 'code',
          client_id: clientId,
          redirect_uri: callback,
          code_challenge: challenge,
          code_challenge_method: 'S256',
          resource,
          scope: 'mcp:read offline_access',
        }).toString(),
    );
    assert.equal(authorization.status, 200);
    const ticket = /name="ticket" value="([A-Za-z0-9_-]{43})"/.exec(
      await authorization.text(),
    )?.[1];
    assert.ok(ticket);
    const approved = await post('/oauth/consent', { ticket, approved: 'yes' }, cookie);
    assert.equal(approved.status, 303);
    const code = new URL(approved.headers.get('location') ?? '').searchParams.get('code');
    assert.ok(code);
    const tokenResponse = await exchange(clientId, code, verifier);
    assert.equal(tokenResponse.status, 200);
    const token: unknown = await tokenResponse.json();
    assert.ok(
      token !== null &&
        typeof token === 'object' &&
        'access_token' in token &&
        typeof token.access_token === 'string' &&
        'refresh_token' in token &&
        typeof token.refresh_token === 'string',
    );
    const valid = await fetch(url + '/mcp', {
      method: 'POST',
      headers: {
        accept: 'application/json, text/event-stream',
        authorization: 'Bearer ' + token.access_token,
        origin: issuer,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/list', params: {} }),
    });
    assert.equal(valid.status, 200);
    const revoked = await post('/oauth/revoke', {
      client_id: clientId,
      token: token.refresh_token,
    });
    assert.equal(revoked.status, 200);
    const denied = await fetch(url + '/mcp', {
      method: 'POST',
      headers: {
        accept: 'application/json, text/event-stream',
        authorization: 'Bearer ' + token.access_token,
        origin: issuer,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/list', params: {} }),
    });
    assert.equal(denied.status, 401);
  });

  it('parses signup forms and preserves a separate consent step', async () => {
    const clientId = await newClient();
    const { ticket, verifier } = await authorize(clientId);
    const signupPage = await fetch(url + '/oauth/register?ticket=' + encodeURIComponent(ticket));
    assert.equal(signupPage.status, 200);
    assert.match(await signupPage.text(), /Vytvořit účet Hurtz/);

    const registered = await post('/oauth/register-account', {
      ticket,
      fullName: 'New OAuth customer',
      email: 'oauth-signup@example.com',
      password,
    });
    assert.equal(registered.status, 303);
    const cookie = registered.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    const issuedCodes = await dataSource.getRepository(OAuthGrant).countBy({
      clientId,
      type: OAuthGrantType.CODE,
    });
    assert.equal(issuedCodes, 0, 'registration does not grant OAuth consent');
    const continuePage = await fetch(url + '/oauth/continue?ticket=' + encodeURIComponent(ticket), {
      headers: { cookie },
    });
    assert.equal(continuePage.status, 200);
    assert.match(await continuePage.text(), /oauth-signup@example.com/);

    const approved = await post('/oauth/consent', { ticket, approved: 'yes' }, cookie);
    assert.equal(approved.status, 303);
    const code = new URL(approved.headers.get('location') ?? '').searchParams.get('code');
    assert.ok(code);
    assert.equal((await exchange(clientId, code, verifier)).status, 200);
  });

  it('deletes expired orphaned clients but retains clients with grants', async () => {
    const orphan = await newClient();
    const active = await newClient();
    await authorize(active);
    const clients = dataSource.getRepository(OAuthClient);
    const old = new Date('2026-08-01T00:00:00.000Z');
    await clients.update({ clientId: orphan }, { createdAt: old });
    await clients.update({ clientId: active }, { createdAt: old });
    const removed = await app
      .get(OAuthService)
      .cleanupOrphanedClients(new Date('2026-09-01T00:00:00.000Z'), 50);
    assert.equal(removed, 1);
    assert.equal(await clients.findOneBy({ clientId: orphan }), null);
    assert.ok(await clients.findOneBy({ clientId: active }));
  });

  it('denies consent even with a valid existing session', async () => {
    const clientId = await newClient();
    const { ticket } = await authorize(clientId);
    const cookie = await registerUser('oauth-denied@example.com');
    const response = await post('/oauth/consent', { ticket, approved: 'no' }, cookie);
    assert.equal(response.status, 303);
    assert.equal(
      new URL(response.headers.get('location') ?? '').searchParams.get('error'),
      'access_denied',
    );
  });
});
