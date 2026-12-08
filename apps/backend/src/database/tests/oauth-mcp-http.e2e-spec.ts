import assert from 'node:assert/strict';
import { Server } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { after, before, describe, it } from 'node:test';

import type { INestApplication } from '@nestjs/common';
import { z } from 'zod';
import { DEMO_VEHICLES } from '../seeds/demo-fleet.data';
import { seedDemoFleet } from '../seeds/seed-demo-fleet';
import { AuditService } from '../../modules/audit/services/audit.service';
import { AuditLog, AuditSource } from '../../modules/audit/entities/audit-log.entity';
import { Reservation } from '../../modules/reservations/entities/reservation.entity';
import { OAuthGrant, OAuthGrantType } from '../../modules/oauth/entities/oauth-grant.entity';
import { OAuthClient } from '../../modules/oauth/entities/oauth-client.entity';
import { OAuthRepository } from '../../modules/oauth/repositories/oauth.repository';
import { OAuthService } from '../../modules/oauth/services/oauth.service';
import { User, UserRole } from '../../modules/auth/entities/user.entity';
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

async function authorize(clientId: string, scope = 'mcp:read mcp:write') {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: callback,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource,
    scope,
    state: 'state-123',
  });
  const response = await fetch(url + '/oauth/authorize?' + params.toString(), {
    redirect: 'manual',
    headers: { 'accept-language': 'cs;q=0.1, en-US;q=0.9' },
  });
  assert.equal(response.status, 200);
  // Browsers derive the consent POST's Origin from this; no-referrer makes it `null`.
  assert.equal(response.headers.get('referrer-policy'), 'same-origin');
  // Otherwise the browser blocks the consent form's 303 redirect back to the client.
  assert.match(
    response.headers.get('content-security-policy') ?? '',
    /form-action 'self' http:\/\/127\.0\.0\.1:9999;/,
  );
  const html = await response.text();
  assert.match(html, /<html lang="en">/);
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

async function obtainAccessToken(email: string, scope: string): Promise<string> {
  await registerUser(email);
  const clientId = await newClient();
  const auth = await authorize(clientId, scope);
  const approval = await post('/oauth/consent', {
    ticket: auth.ticket,
    approved: 'yes',
    email,
    password,
  });
  assert.equal(approval.status, 303);
  const code = new URL(approval.headers.get('location') ?? '').searchParams.get('code');
  assert.ok(code);
  const response = await exchange(clientId, code, auth.verifier);
  assert.equal(response.status, 200);
  return z.object({ access_token: z.string() }).parse(await response.json()).access_token;
}

async function rpc(token: string, method: string, params: Record<string, unknown>) {
  const response = await fetch(url + '/mcp', {
    method: 'POST',
    // Remote server-side assistants need no browser cookie or Origin header.
    headers: {
      accept: 'application/json, text/event-stream',
      authorization: 'Bearer ' + token,
      'content-type': 'application/json',
      'mcp-protocol-version': '2025-11-25',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  assert.equal(response.status, 200);
  const envelope = z.object({ jsonrpc: z.literal('2.0'), id: z.literal(1), result: z.unknown() });
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.startsWith('text/event-stream')) {
    const events = (await response.text()).split(/\r?\n\r?\n/);
    for (const event of events) {
      const data = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n');
      if (data === '') continue;
      const result = envelope.safeParse(JSON.parse(data));
      if (result.success) return result.data.result;
    }
    throw new Error('MCP stream ended without a JSON-RPC response');
  }
  assert.ok(contentType.startsWith('application/json'));
  return envelope.parse(await response.json()).result;
}

const toolResult = z.object({
  content: z.array(z.object({ type: z.literal('text'), text: z.string() })),
  structuredContent: z.record(z.string(), z.unknown()).optional(),
  isError: z.boolean().optional(),
});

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
      'TRUNCATE TABLE database_seeds, oauth_grants, oauth_clients, reservation_idempotency, ' +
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

  it('rejects an incorrect PKCE verifier and revokes the family after concurrent refresh reuse', async () => {
    const clientId = await newClient();
    const cookie = await registerUser('oauth-replay@example.com');
    const { ticket, verifier } = await authorize(clientId, 'mcp:read offline_access');
    const approved = await post('/oauth/consent', { ticket, approved: 'yes' }, cookie);
    const code = new URL(approved.headers.get('location') ?? '').searchParams.get('code');
    assert.ok(code);
    const malformed = await exchange(clientId, code, 'short');
    assert.equal(malformed.status, 400);
    assert.deepEqual(await malformed.json(), { error: 'invalid_grant' });
    const rejected = await fetch(url + '/oauth/token', {
      method: 'POST',
      headers: { accept: 'text/html', origin: issuer },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        code,
        code_verifier: 'z'.repeat(43),
        redirect_uri: callback,
        resource,
      }),
    });
    assert.equal(rejected.status, 400);
    assert.match(rejected.headers.get('content-type') ?? '', /^application\/json/);
    assert.equal(
      z.object({ error: z.string() }).parse(await rejected.json()).error,
      'invalid_grant',
    );

    const issued = await fetch(url + '/oauth/token', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: issuer },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        client_id: clientId,
        code,
        code_verifier: verifier,
        redirect_uri: callback,
        resource,
      }),
    });
    assert.equal(issued.status, 200);
    const { refresh_token: refreshToken } = z
      .object({ refresh_token: z.string() })
      .parse(await issued.json());
    const refresh = () =>
      post('/oauth/token', {
        grant_type: 'refresh_token',
        client_id: clientId,
        refresh_token: refreshToken,
        resource,
      });
    const responses = await Promise.all([refresh(), refresh()]);
    const success = responses.find((response) => response.status === 200);
    const replay = responses.find((response) => response.status === 400);
    assert.ok(success);
    assert.ok(replay);
    assert.equal(z.object({ error: z.string() }).parse(await replay.json()).error, 'invalid_grant');
    const { access_token: accessToken } = z
      .object({ access_token: z.string() })
      .parse(await success.json());
    const mcp = await fetch(url + '/mcp', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + accessToken },
    });
    assert.equal(mcp.status, 401);
  });

  it('rolls back code consumption and access token issuance when saving the refresh token fails', async (t) => {
    const clientId = await newClient();
    const cookie = await registerUser('oauth-rollback@example.com');
    const { ticket, verifier } = await authorize(clientId, 'mcp:read offline_access');
    const approved = await post('/oauth/consent', { ticket, approved: 'yes' }, cookie);
    const code = new URL(approved.headers.get('location') ?? '').searchParams.get('code');
    assert.ok(code);

    const repository = app.get(OAuthRepository);
    const saveGrant = repository.saveGrant.bind(repository);
    const failedWrite = t.mock.method(repository, 'saveGrant', async (grant: OAuthGrant) => {
      if (grant.type === OAuthGrantType.REFRESH) throw new Error('Simulated refresh write failure');
      return saveGrant(grant);
    });
    try {
      const response = await exchange(clientId, code, verifier);
      assert.equal(response.status, 500);
      assert.deepEqual(await response.json(), { error: 'server_error' });
      const rows = await dataSource.getRepository(OAuthGrant).findBy({ clientId });
      assert.deepEqual(
        rows.map((row) => row.type),
        [OAuthGrantType.CODE],
      );
      assert.equal(failedWrite.mock.callCount(), 2);
    } finally {
      failedWrite.mock.restore();
    }
    const retried = await exchange(clientId, code, verifier);
    assert.equal(retried.status, 200);
    const tokens = z.object({ access_token: z.string(), refresh_token: z.string() });
    tokens.parse(await retried.json());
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
  it('preserves local session authentication and never falls back from an invalid bearer', async () => {
    const cookie = await registerUser('oauth-local-mcp@example.com');
    const options = {
      method: 'POST',
      headers: {
        origin: issuer,
        cookie,
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
        'mcp-protocol-version': '2025-11-25',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    };
    const local = await fetch(url + '/mcp', options);
    assert.equal(local.status, 200);
    await local.arrayBuffer();
    const rejected = await fetch(url + '/mcp', {
      ...options,
      headers: { ...options.headers, authorization: 'Bearer invalid' },
    });
    assert.equal(rejected.status, 401);
    await rejected.arrayBuffer();
  });

  it('publishes OAuth discovery and an authentication challenge for remote assistants', async () => {
    const unauthorized = await fetch(url + '/mcp', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    assert.equal(unauthorized.status, 401);
    assert.match(unauthorized.headers.get('www-authenticate') ?? '', /^Bearer /);
    assert.ok(
      unauthorized.headers
        .get('www-authenticate')
        ?.includes(`resource_metadata="${issuer}/.well-known/oauth-protected-resource/mcp"`),
    );
    assert.equal(
      z.object({ error: z.string() }).parse(await unauthorized.json()).error,
      'invalid_token',
    );
    const metadata = await fetch(url + '/.well-known/oauth-protected-resource/mcp');
    assert.equal(metadata.status, 200);
    assert.deepEqual(await metadata.json(), {
      resource,
      authorization_servers: [issuer],
      scopes_supported: ['mcp:read', 'mcp:write'],
    });
    const rootMetadata = await fetch(url + '/.well-known/oauth-protected-resource');
    assert.equal(rootMetadata.status, 200);
    assert.deepEqual(await rootMetadata.json(), {
      resource,
      authorization_servers: [issuer],
      scopes_supported: ['mcp:read', 'mcp:write'],
    });
    const response = await fetch(url + '/.well-known/oauth-authorization-server');
    assert.equal(response.status, 200);
    const oauth = z
      .object({
        issuer: z.literal(issuer),
        registration_endpoint: z.literal(issuer + '/oauth/register'),
        token_endpoint_auth_methods_supported: z.array(z.string()),
        code_challenge_methods_supported: z.array(z.string()),
      })
      .parse(await response.json());
    assert.ok(oauth.token_endpoint_auth_methods_supported.includes('none'));
    assert.ok(oauth.code_challenge_methods_supported.includes('S256'));
  });

  it('supports the MCP initialize, discovery and booking flow with OAuth scope enforcement', async (t) => {
    await seedDemoFleet(dataSource);
    const readToken = await obtainAccessToken('mcp-read@example.com', 'mcp:read');
    const writeToken = await obtainAccessToken('mcp-write@example.com', 'mcp:read mcp:write');
    const initialized = z
      .object({
        protocolVersion: z.literal('2025-11-25'),
        serverInfo: z.object({ name: z.literal('hurtz-rental') }),
        capabilities: z.object({ tools: z.object({}).passthrough() }),
      })
      .parse(
        await rpc(writeToken, 'initialize', {
          protocolVersion: '2025-11-25',
          capabilities: {},
          clientInfo: { name: 'Generic assistant', version: '1.0.0' },
        }),
      );
    assert.equal(initialized.serverInfo.name, 'hurtz-rental');
    const notification = await fetch(url + '/mcp', {
      method: 'POST',
      headers: {
        accept: 'application/json, text/event-stream',
        authorization: 'Bearer ' + writeToken,
        'content-type': 'application/json',
        'mcp-protocol-version': initialized.protocolVersion,
      },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    });
    assert.equal(notification.status, 202);
    await notification.text();
    const tools = z
      .object({
        tools: z.array(
          z.object({
            name: z.string(),
            inputSchema: z.object({ type: z.literal('object') }),
            annotations: z.object({ readOnlyHint: z.boolean() }),
          }),
        ),
      })
      .parse(await rpc(writeToken, 'tools/list', {})).tools;
    assert.deepEqual(
      tools.map((tool) => tool.name).sort(),
      [
        'list_branches',
        'get_vehicle_details',
        'list_my_reservations',
        'get_reservation_details',
        'search_vehicles',
        'quote_reservation',
        'create_reservation',
        'cancel_reservation',
        'get_my_profile',
        'update_my_profile',
        'get_my_driver_readiness',
        'get_reservation_statement',
        'list_reservation_payments',
        'get_rental_instructions',
        'report_after_hours_return',
        'list_handover_reports',
        'submit_handover_report',
        'quote_reservation_change',
        'change_reservation',
      ].sort(),
    );
    for (const tool of tools) {
      assert.equal(
        tool.annotations.readOnlyHint,
        ![
          'create_reservation',
          'cancel_reservation',
          'update_my_profile',
          'report_after_hours_return',
          'submit_handover_report',
          'change_reservation',
        ].includes(tool.name),
      );
    }
    const call = async (token: string, name: string, args: Record<string, unknown>) =>
      toolResult.parse(await rpc(token, 'tools/call', { name, arguments: args }));
    const branches = await call(readToken, 'list_branches', {});
    assert.notEqual(branches.isError, true);
    assert.equal(z.array(z.unknown()).parse(branches.structuredContent?.branches).length, 2);
    const vehicleId = DEMO_VEHICLES[0]!.id;
    const period = {
      vehicleId,
      startAt: '2027-01-11T10:00:00+01:00',
      endAt: '2027-01-12T10:00:00+01:00',
    };
    const details = await call(readToken, 'get_vehicle_details', { vehicleId });
    assert.notEqual(details.isError, true);
    const publicVehicle = z
      .record(z.string(), z.unknown())
      .parse(details.structuredContent?.vehicle);
    for (const field of ['latitude', 'longitude', 'odometerKm', 'vin']) {
      assert.equal(field in publicVehicle, false);
    }
    const search = await call(readToken, 'search_vehicles', {
      startAt: period.startAt,
      endAt: period.endAt,
    });
    assert.notEqual(search.isError, true);
    const quoteResult = await call(readToken, 'quote_reservation', period);
    assert.notEqual(quoteResult.isError, true);
    const quote = z
      .object({
        totalPriceCents: z.number(),
        currency: z.string(),
        fingerprint: z.string(),
      })
      .parse(quoteResult.structuredContent?.quote);
    const booking = {
      ...period,
      quotedTotalPriceCents: quote.totalPriceCents,
      quotedCurrency: quote.currency,
      quoteFingerprint: quote.fingerprint,
      idempotencyKey: 'mcp-http-booking',
    };
    const denied = await call(readToken, 'create_reservation', booking);
    assert.equal(denied.isError, true);
    assert.equal(await dataSource.getRepository(Reservation).count(), 0);
    const created = await call(writeToken, 'create_reservation', booking);
    assert.notEqual(created.isError, true);
    const reservation = z.object({ id: z.uuid() }).parse(created.structuredContent?.reservation);
    const retried = await call(writeToken, 'create_reservation', booking);
    assert.notEqual(retried.isError, true);
    assert.equal(
      z.object({ id: z.uuid() }).parse(retried.structuredContent?.reservation).id,
      reservation.id,
    );
    assert.equal(await dataSource.getRepository(Reservation).count(), 1);
    const listed = await call(writeToken, 'list_my_reservations', {});
    assert.notEqual(listed.isError, true);
    const own = await call(writeToken, 'get_reservation_details', {
      reservationId: reservation.id,
    });
    assert.notEqual(own.isError, true);
    const foreign = await call(readToken, 'get_reservation_details', {
      reservationId: reservation.id,
    });
    assert.equal(foreign.isError, true);
    const ownInput = { reservationId: reservation.id };
    const profile = await call(writeToken, 'get_my_profile', {});
    assert.notEqual(profile.isError, true);
    const deniedProfile = await call(readToken, 'update_my_profile', { phone: '+420777123456' });
    assert.equal(deniedProfile.isError, true);
    const updated = await call(writeToken, 'update_my_profile', {
      phone: '+420777123456',
      driverLicenseNumber: 'AB123456',
      driverLicenseValidUntil: '2030-12-31',
      driverLicenseCategories: ['B'],
    });
    assert.notEqual(updated.isError, true);
    assert.equal(
      z.object({ phone: z.literal('+420777123456') }).parse(updated.structuredContent?.profile)
        .phone,
      '+420777123456',
    );
    assert.equal(
      Object.hasOwn(
        z.record(z.string(), z.unknown()).parse(updated.structuredContent?.profile),
        'driverLicenseVerifiedAt',
      ),
      false,
    );
    const forgedProfile = await call(writeToken, 'update_my_profile', {
      driverLicenseVerifiedAt: '2026-01-01',
    });
    assert.equal(forgedProfile.isError, true);
    for (const name of [
      'get_reservation_statement',
      'list_reservation_payments',
      'get_rental_instructions',
    ]) {
      assert.notEqual((await call(writeToken, name, ownInput)).isError, true);
      assert.equal((await call(readToken, name, ownInput)).isError, true);
    }
    const statement = await call(writeToken, 'get_reservation_statement', ownInput);
    assert.equal(
      z.object({ remainingAmount: z.number() }).parse(statement.structuredContent?.statement)
        .remainingAmount,
      quote.totalPriceCents / 100,
    );
    const changePeriod = {
      ...ownInput,
      startAt: period.startAt,
      endAt: '2027-01-13T10:00:00+01:00',
    };
    assert.equal((await call(readToken, 'quote_reservation_change', changePeriod)).isError, true);
    const changeQuoteResult = await call(writeToken, 'quote_reservation_change', changePeriod);
    assert.notEqual(changeQuoteResult.isError, true);
    const changeQuote = z
      .object({ totalPriceCents: z.number(), currency: z.string(), fingerprint: z.string() })
      .parse(changeQuoteResult.structuredContent?.quote);
    const changeBooking = {
      ...changePeriod,
      quoteFingerprint: changeQuote.fingerprint,
      quotedTotalPriceCents: changeQuote.totalPriceCents,
      quotedCurrency: changeQuote.currency,
    };
    assert.equal((await call(readToken, 'change_reservation', changeBooking)).isError, true);
    assert.equal(
      (await call(writeToken, 'change_reservation', { ...changeBooking, quotedTotalPriceCents: 1 }))
        .isError,
      true,
    );
    assert.equal(
      await dataSource.getRepository(AuditLog).count({ where: { action: 'change_reservation' } }),
      0,
    );
    const blockingPeriod = {
      vehicleId,
      startAt: '2027-01-12T10:00:00+01:00',
      endAt: '2027-01-13T10:00:00+01:00',
    };
    const blockingQuote = z
      .object({ totalPriceCents: z.number(), currency: z.string(), fingerprint: z.string() })
      .parse(
        (await call(writeToken, 'quote_reservation', blockingPeriod)).structuredContent?.quote,
      );
    const blockingReservation = z.object({ id: z.uuid() }).parse(
      (
        await call(writeToken, 'create_reservation', {
          ...blockingPeriod,
          quoteFingerprint: blockingQuote.fingerprint,
          quotedTotalPriceCents: blockingQuote.totalPriceCents,
          quotedCurrency: blockingQuote.currency,
          idempotencyKey: 'mcp-http-change-blocker',
        })
      ).structuredContent?.reservation,
    );
    assert.equal((await call(writeToken, 'change_reservation', changeBooking)).isError, true);
    assert.equal(
      await dataSource.getRepository(AuditLog).count({ where: { action: 'change_reservation' } }),
      0,
    );
    assert.notEqual(
      (await call(writeToken, 'cancel_reservation', { reservationId: blockingReservation.id }))
        .isError,
      true,
    );
    const auditFailure = t.mock.method(app.get(AuditService), 'record', async () => {
      throw new Error('Simulated audit failure');
    });
    try {
      assert.equal((await call(writeToken, 'change_reservation', changeBooking)).isError, true);
    } finally {
      auditFailure.mock.restore();
    }
    assert.equal(
      await dataSource.getRepository(AuditLog).count({ where: { action: 'change_reservation' } }),
      0,
    );
    assert.equal(
      (
        await dataSource.getRepository(Reservation).findOneByOrFail({ id: reservation.id })
      ).endAt.toISOString(),
      '2027-01-12T09:00:00.000Z',
    );
    const changes = await Promise.all([
      call(writeToken, 'change_reservation', changeBooking),
      call(writeToken, 'change_reservation', changeBooking),
    ]);
    assert.equal(changes.filter((value) => value.isError !== true).length, 1);
    assert.equal(changes.filter((value) => value.isError === true).length, 1);
    assert.equal(
      await dataSource.getRepository(AuditLog).count({ where: { action: 'change_reservation' } }),
      1,
    );
    const changeAudit = await dataSource
      .getRepository(AuditLog)
      .findOneByOrFail({ action: 'change_reservation' });
    assert.equal(changeAudit.source, 'MCP');
    const profileAudit = await dataSource
      .getRepository(AuditLog)
      .findOneByOrFail({ action: 'update_customer_profile' });
    assert.equal(profileAudit.source, 'MCP');
    const changedReservation = await dataSource
      .getRepository(Reservation)
      .findOneByOrFail({ id: reservation.id });
    assert.equal(changedReservation.endAt.toISOString(), '2027-01-13T09:00:00.000Z');
    assert.equal(changedReservation.totalPrice, changeQuote.totalPriceCents / 100);
    await assert.rejects(
      dataSource.query('UPDATE reservations SET "totalPrice" = "totalPrice" + 1 WHERE id = $1', [
        reservation.id,
      ]),
    );
    const overlap = await call(writeToken, 'quote_reservation', {
      vehicleId,
      startAt: '2027-01-12T10:00:00+01:00',
      endAt: '2027-01-14T10:00:00+01:00',
    });
    assert.equal(overlap.isError, true);
    const reschedule = {
      ...ownInput,
      startAt: '2027-01-18T10:00:00+01:00',
      endAt: '2027-01-19T10:00:00+01:00',
    };
    const movedQuote = z
      .object({ totalPriceCents: z.number(), currency: z.string(), fingerprint: z.string() })
      .parse(
        (await call(writeToken, 'quote_reservation_change', reschedule)).structuredContent?.quote,
      );
    assert.notEqual(
      (
        await call(writeToken, 'change_reservation', {
          ...reschedule,
          quoteFingerprint: movedQuote.fingerprint,
          quotedTotalPriceCents: movedQuote.totalPriceCents,
          quotedCurrency: movedQuote.currency,
        })
      ).isError,
      true,
    );
    const cancelled = await call(writeToken, 'cancel_reservation', {
      reservationId: reservation.id,
    });
    assert.notEqual(cancelled.isError, true);
    assert.equal(
      z.object({ status: z.literal('CANCELLED') }).parse(cancelled.structuredContent?.reservation)
        .status,
      'CANCELLED',
    );
    assert.equal((await call(writeToken, 'quote_reservation_change', changePeriod)).isError, true);
    const invalid = await call(readToken, 'get_vehicle_details', { vehicleId: 'invalid' });
    assert.equal(invalid.isError, true);
  });

  it('serves fleet and photo tools only to administrators and audits MCP writes', async () => {
    await seedDemoFleet(dataSource);
    const adminEmail = 'mcp-admin@example.com';
    const adminToken = await obtainAccessToken(adminEmail, 'mcp:read mcp:write');
    await dataSource.getRepository(User).update({ email: adminEmail }, { role: UserRole.ADMIN });
    const customerToken = await obtainAccessToken('mcp-customer@example.com', 'mcp:read');
    const toolNames = async (token: string) =>
      z
        .object({ tools: z.array(z.object({ name: z.string() })) })
        .parse(await rpc(token, 'tools/list', {}))
        .tools.map((tool) => tool.name);
    const adminTools = await toolNames(adminToken);
    assert.ok(adminTools.includes('admin_set_vehicle_images'));
    assert.ok(adminTools.includes('admin_list_handover_reports'));
    assert.ok(adminTools.includes('get_my_profile'));
    assert.ok(adminTools.includes('update_my_profile'));
    assert.ok(adminTools.includes('create_reservation'));
    assert.ok((await toolNames(customerToken)).every((name) => !name.startsWith('admin_')));

    const call = async (token: string, name: string, args: Record<string, unknown>) =>
      toolResult.parse(await rpc(token, 'tools/call', { name, arguments: args }));
    const vehicleId = DEMO_VEHICLES[0]!.id;
    const images = [
      { url: 'https://cdn.example.com/front.jpg', description: 'Front view' },
      { url: 'https://cdn.example.com/rear.jpg', description: 'Rear view' },
    ];
    // Customers' servers do not register admin tools, so the call is a protocol error.
    await assert.rejects(() =>
      rpc(customerToken, 'tools/call', {
        name: 'admin_list_vehicle_images',
        arguments: { vehicleId },
      }),
    );
    const saved = await call(adminToken, 'admin_set_vehicle_images', { vehicleId, images });
    assert.notEqual(saved.isError, true);
    const listed = z
      .array(z.object({ url: z.string(), description: z.string(), position: z.number() }))
      .parse(
        (await call(adminToken, 'admin_list_vehicle_images', { vehicleId })).structuredContent
          ?.images,
      );
    assert.deepEqual(
      listed.map(({ url: imageUrl, position }) => [position, imageUrl]),
      [
        [0, images[0]!.url],
        [1, images[1]!.url],
      ],
    );
    const updated = await call(adminToken, 'admin_update_fleet_vehicle', {
      vehicleId,
      status: 'MAINTENANCE',
    });
    assert.notEqual(updated.isError, true);
    const audits = await dataSource.getRepository(AuditLog).find({
      where: { entityId: vehicleId },
      select: { action: true, source: true },
    });
    assert.deepEqual(audits.map(({ action, source }) => [action, source]).sort(), [
      ['replace_vehicle_images', AuditSource.MCP],
      ['update_fleet_vehicle', AuditSource.MCP],
    ]);

    // End-to-end admin MCP flow: offline customer -> profile -> availability -> quote -> booking -> payment -> cancel.
    const createdCustomer = await call(adminToken, 'admin_create_customer', {
      fullName: 'MCP Walk In',
      email: 'mcp-walkin@example.com',
      phone: '+420 777 555 666',
    });
    assert.notEqual(createdCustomer.isError, true);
    const offlineCustomerId = z
      .object({ userId: z.uuid(), accountStatus: z.literal('PENDING') })
      .parse(createdCustomer.structuredContent?.customer).userId;

    const listedCustomers = await call(adminToken, 'admin_list_customers', { query: '555666' });
    assert.notEqual(listedCustomers.isError, true);
    assert.equal(
      z
        .object({ items: z.array(z.object({ userId: z.uuid() })) })
        .parse(listedCustomers.structuredContent?.customers).items[0]?.userId,
      offlineCustomerId,
    );

    const updatedProfile = await call(adminToken, 'admin_update_customer_profile', {
      userId: offlineCustomerId,
      dateOfBirth: '1993-04-12',
      driverLicenseNumber: 'MC123456',
      driverLicenseValidUntil: '2032-12-31',
      driverLicenseCategories: ['B'],
    });
    assert.notEqual(updatedProfile.isError, true);

    const startAt = new Date(Date.now() + 10 * 86_400_000).toISOString();
    const endAt = new Date(Date.now() + 12 * 86_400_000).toISOString();
    const readiness = await call(adminToken, 'admin_get_customer_driver_readiness', {
      userId: offlineCustomerId,
      startAt,
      endAt,
    });
    assert.equal(
      z.object({ isReady: z.boolean() }).parse(readiness.structuredContent?.readiness).isReady,
      true,
    );

    const available = await call(adminToken, 'admin_search_available_vehicles', {
      startAt,
      endAt,
      sort: 'PRICE_ASC',
      limit: 5,
    });
    assert.notEqual(available.isError, true);
    const chosenVehicleId = z
      .object({ items: z.array(z.object({ id: z.uuid() })).min(1) })
      .parse(available.structuredContent?.vehicles).items[0]!.id;

    const quote = z
      .object({
        fingerprint: z.string(),
        totalPriceCents: z.number().int(),
        currency: z.string(),
      })
      .parse(
        (
          await call(adminToken, 'admin_quote_reservation', {
            vehicleId: chosenVehicleId,
            startAt,
            endAt,
          })
        ).structuredContent?.quote,
      );

    const booking = z.object({ id: z.uuid() }).parse(
      (
        await call(adminToken, 'admin_create_reservation', {
          customerUserId: offlineCustomerId,
          vehicleId: chosenVehicleId,
          startAt,
          endAt,
          quoteFingerprint: quote.fingerprint,
          quotedTotalPriceCents: quote.totalPriceCents,
          quotedCurrency: quote.currency,
        })
      ).structuredContent?.reservation,
    );

    const recordedPayment = await call(adminToken, 'admin_record_payment', {
      reservationId: booking.id,
      amount: 500,
      method: 'CASH',
    });
    assert.notEqual(recordedPayment.isError, true);

    const statement = z
      .object({ paidAmount: z.number() })
      .parse(
        (await call(adminToken, 'admin_get_reservation_statement', { reservationId: booking.id }))
          .structuredContent?.statement,
      );
    assert.equal(statement.paidAmount, 500);

    const cancelled = await call(adminToken, 'admin_cancel_reservation', {
      reservationId: booking.id,
      reason: 'Cancelled via admin MCP test',
    });
    assert.notEqual(cancelled.isError, true);

    const reservationAudits = await dataSource.getRepository(AuditLog).find({
      where: { entityId: booking.id },
      select: { action: true, source: true },
    });
    assert.deepEqual(reservationAudits.map(({ action, source }) => [action, source]).sort(), [
      ['cancel_reservation', AuditSource.MCP],
      ['create_reservation', AuditSource.MCP],
    ]);

    // Admin acting as customer over MCP: directory lists admin, profile updates work,
    // admin can book for themselves, and customer tools still reject foreign bookings.
    const adminList = z
      .object({
        items: z.array(z.object({ userId: z.uuid(), email: z.string(), role: z.string() })),
      })
      .parse(
        (await call(adminToken, 'admin_list_customers', { query: adminEmail })).structuredContent
          ?.customers,
      );
    const adminRecord = adminList.items.find((item) => item.email === adminEmail);
    assert.ok(adminRecord !== undefined);
    assert.equal(adminRecord.role, UserRole.ADMIN);

    const selfUpdated = await call(adminToken, 'update_my_profile', {
      phone: '+420 777 111 000',
      dateOfBirth: '1989-07-15',
      driverLicenseNumber: 'AD123456',
      driverLicenseValidUntil: '2033-12-31',
      driverLicenseCategories: ['B'],
    });
    assert.notEqual(selfUpdated.isError, true);

    const adminReadiness = z.object({ isReady: z.boolean() }).parse(
      (
        await call(adminToken, 'admin_get_customer_driver_readiness', {
          userId: adminRecord.userId,
          startAt,
          endAt,
        })
      ).structuredContent?.readiness,
    );
    assert.equal(adminReadiness.isReady, true);

    const adminSelfBooking = z.object({ id: z.uuid() }).parse(
      (
        await call(adminToken, 'admin_create_reservation', {
          customerUserId: adminRecord.userId,
          vehicleId: chosenVehicleId,
          startAt,
          endAt,
          quoteFingerprint: quote.fingerprint,
          quotedTotalPriceCents: quote.totalPriceCents,
          quotedCurrency: quote.currency,
        })
      ).structuredContent?.reservation,
    );
    assert.notEqual(
      (await call(adminToken, 'get_reservation_statement', { reservationId: adminSelfBooking.id }))
        .isError,
      true,
    );
    // Customer billing tool must reject another user's reservation even for an admin.
    assert.equal(
      (await call(adminToken, 'get_reservation_statement', { reservationId: booking.id })).isError,
      true,
    );
  });
});
