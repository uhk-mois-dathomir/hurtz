import { TransactionHost } from '@nestjs-cls/transactional';
import { createTestTransactionHost } from '../../../common/testing/transaction-host';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { describe, it } from 'node:test';

import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { z } from 'zod';

import { AuthService } from '../../auth/services/auth.service';
import { UserRole } from '../../auth/entities/user.entity';
import type { OAuthClient } from '../entities/oauth-client.entity';
import { OAuthGrant, OAuthGrantType } from '../entities/oauth-grant.entity';
import { OAuthRepository } from '../repositories/oauth.repository';
import { OAuthError, OAuthService } from '../services/oauth.service';

const RESOURCE = 'https://hurtz.example/mcp';
const ISSUER = 'https://hurtz.example';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const VERIFIER = 'v'.repeat(43);
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

async function createFixture({ expireOnConsume = false } = {}) {
  const clients = new Map<string, OAuthClient>();
  const grants = new Map<string, OAuthGrant>();
  const user = {
    id: USER_ID,
    fullName: 'Customer',
    email: 'customer@example.com',
    role: UserRole.CUSTOMER,
  };
  const repository = {
    findClient: async (id: string) => clients.get(id) ?? null,
    saveClient: async (client: OAuthClient) => {
      clients.set(client.clientId, client);
      return client;
    },
    saveGrant: async (grant: OAuthGrant) => {
      grants.set(grant.tokenHash, grant);
      return grant;
    },
    findGrant: async (type: OAuthGrantType, token: string) => {
      const grant = grants.get(token);
      return grant?.type === type ? grant : null;
    },
    lockClientForUser: async () => {},
    findGrantForUpdate: async (type: OAuthGrantType, token: string) => {
      const grant = grants.get(token);
      return grant?.type === type ? grant : null;
    },
    consumeGrant: async (type: OAuthGrantType, token: string) => {
      const grant = grants.get(token);
      if (grant?.type !== type || grant.expiresAt.getTime() <= Date.now()) return null;
      if (expireOnConsume && type === OAuthGrantType.CODE) return null;
      if (type === OAuthGrantType.REFRESH) {
        const before = { ...grant };
        if (grant.usedAt === null) grant.usedAt = new Date();
        return before;
      }
      grants.delete(token);
      return grant;
    },
    revokeFamily: async (familyId: string) => {
      for (const [key, grant] of grants) if (grant.familyId === familyId) grants.delete(key);
    },
    revokeClientForUser: async (userId: string, clientId: string) => {
      for (const [key, grant] of grants)
        if (grant.userId === userId && grant.clientId === clientId) grants.delete(key);
    },
    listConnectedClients: async (userId: string) =>
      [...clients.values()].filter((client) =>
        [...grants.values()].some(
          (grant) =>
            grant.clientId === client.clientId &&
            grant.userId === userId &&
            grant.expiresAt.getTime() > Date.now() &&
            [OAuthGrantType.ACCESS, OAuthGrantType.REFRESH].includes(grant.type),
        ),
      ),
    deleteGrant: async (_type: OAuthGrantType, token: string) => {
      grants.delete(token);
    },
    transaction: async <T>(fn: (manager: object) => Promise<T>) => fn({}),
    deleteExpired: async (now: Date) => {
      let count = 0;
      for (const [key, grant] of grants) {
        if (grant.expiresAt <= now) {
          grants.delete(key);
          count += 1;
        }
      }
      return count;
    },
  };
  let authVersion = 0;
  const auth = {
    authenticateCredentials: async (email: string, password: string) => {
      if (email !== user.email || password !== 'password') throw new UnauthorizedException();
      return user;
    },
    findActiveUser: async (id: string, requiredVersion?: number | null) =>
      id === user.id && (requiredVersion === undefined || requiredVersion === authVersion)
        ? user
        : null,
    getActiveCredentialVersion: async (id: string) => (id === user.id ? authVersion : null),
    register: async (input: { fullName: string; email: string; password: string }) => ({
      user: { id: 'new-id', fullName: input.fullName, email: input.email },
      sessionToken: 'new-session',
      expiresAt: new Date(Date.now() + 3600000),
    }),
  };
  const config = {
    get: (key: string) =>
      key === 'MCP_PUBLIC_URL' ? RESOURCE : key === 'MCP_OAUTH_ISSUER' ? ISSUER : undefined,
  };
  const moduleRef = await Test.createTestingModule({
    providers: [
      OAuthService,
      { provide: OAuthRepository, useValue: repository },
      { provide: TransactionHost, useValue: createTestTransactionHost(repository) },
      { provide: AuthService, useValue: auth },
      { provide: ConfigService, useValue: config },
    ],
  }).compile();
  const service = moduleRef.get(OAuthService);
  return {
    service,
    exchangeToken: (input: Record<string, string | null | undefined>) =>
      exchangeToken(service, input),
    grants,
    clients,
    user,
    invalidateCredentials: () => {
      authVersion += 1;
    },
  };
}

async function exchangeToken(
  service: OAuthService,
  input: Record<string, string | null | undefined>,
) {
  const handle = service.createTokenHandler();
  const server = createServer((request, response) => {
    request.once('end', () => {
      void handle(Object.assign(request, { body: input }), response);
    });
    request.resume();
  });
  server.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const response = await fetch(`http://127.0.0.1:${address.port}/oauth/token`, {
      method: 'POST',
      body: new URLSearchParams(),
    });
    const payload: unknown = await response.json();
    if (!response.ok)
      throw new OAuthError(z.object({ error: z.string() }).parse(payload).error, response.status);
    return z
      .object({ access_token: z.string(), refresh_token: z.string().optional() })
      .parse(payload);
  } finally {
    server.close();
  }
}

async function begin(
  service: OAuthService,
  scope = 'mcp:read mcp:write offline_access',
  redirectUri = 'http://localhost:4444/callback',
) {
  const client = await service.register({
    client_name: 'AI test',
    redirect_uris: [redirectUri],
    token_endpoint_auth_method: 'none',
  });
  const authorization = await service.authorize({
    response_type: 'code',
    client_id: client.client_id,
    redirect_uri: client.redirect_uris[0],
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
    resource: RESOURCE,
    scope,
    state: 'csrf-state',
  });
  return { client, authorization };
}

describe('OAuth authorization for external MCP clients', () => {
  it('defaults omitted scopes to read-only access', async () => {
    const { service } = await createFixture();
    const client = await service.register({
      client_name: 'Read-only client',
      redirect_uris: ['http://localhost:4444/callback'],
      token_endpoint_auth_method: 'none',
    });
    const authorization = await service.authorize({
      response_type: 'code',
      client_id: client.client_id,
      redirect_uri: client.redirect_uris[0],
      code_challenge: CHALLENGE,
      code_challenge_method: 'S256',
      resource: RESOURCE,
    });
    assert.equal(authorization.scope, 'mcp:read');
    assert.equal((await service.getPendingAuthorization(authorization.ticket)).scope, 'mcp:read');
  });

  it('registers a new customer with a valid ticket but requires separate OAuth consent', async () => {
    const { service, grants } = await createFixture();
    const { authorization } = await begin(service);
    const pending = await service.getPendingAuthorization(authorization.ticket);
    assert.equal(pending.clientName, 'AI test');

    const beforeCount = grants.size;
    const result = await service.registerCustomer(authorization.ticket, {
      fullName: 'New Customer',
      email: 'new@example.com',
      password: 'long-password-123',
    });
    assert.equal(result.user.email, 'new@example.com');
    assert.equal(result.sessionToken, 'new-session');
    assert.equal(grants.size, beforeCount, 'registration must not grant OAuth consent');
    assert.equal(
      [...grants.values()].filter((grant) => grant.type === OAuthGrantType.CODE).length,
      0,
    );
  });

  it('rejects registration on consumed, malformed and expired authorization tickets', async () => {
    const { service, grants } = await createFixture();
    const { authorization } = await begin(service);
    await assert.rejects(
      () =>
        service.registerCustomer('invalid', {
          fullName: 'New Customer',
          email: 'new@example.com',
          password: 'long-password-123',
        }),
      (error: unknown) => error instanceof OAuthError && error.code === 'invalid_request',
    );
    const key = hash(authorization.ticket);
    const grant = grants.get(key);
    assert.ok(grant);
    grant.expiresAt = new Date(Date.now() - 1000);
    await assert.rejects(
      () =>
        service.registerCustomer(authorization.ticket, {
          fullName: 'New Customer',
          email: 'new@example.com',
          password: 'long-password-123',
        }),
      (error: unknown) => error instanceof OAuthError && error.code === 'invalid_request',
    );
  });

  it('retains the OAuth client, scopes and state after post-registration approval', async () => {
    const { service, user, exchangeToken } = await createFixture();
    const { client, authorization } = await begin(service);
    const redirect = new URL(await service.approveAuthenticated(authorization.ticket, user));
    assert.equal(redirect.searchParams.get('state'), 'csrf-state');
    const code = redirect.searchParams.get('code');
    assert.ok(code);
    const token = await exchangeToken({
      grant_type: 'authorization_code',
      client_id: client.client_id,
      resource: RESOURCE,
      code,
      code_verifier: VERIFIER,
      redirect_uri: client.redirect_uris[0],
    });
    assert.ok(token.access_token);
  });

  it('exchanges codes for a legacy callback with an empty fragment using an exact match', async () => {
    const { service, user, exchangeToken } = await createFixture();
    const callback = 'http://localhost:4444/callback#';
    const { client, authorization } = await begin(service, 'mcp:read', callback);
    const redirect = new URL(await service.approveAuthenticated(authorization.ticket, user));
    const input = {
      grant_type: 'authorization_code',
      client_id: client.client_id,
      resource: RESOURCE,
      code: redirect.searchParams.get('code'),
      code_verifier: VERIFIER,
    };
    await assert.rejects(
      () => exchangeToken({ ...input, redirect_uri: callback.slice(0, -1) }),
      (error: unknown) => error instanceof OAuthError && error.code === 'invalid_grant',
    );
    const token = await exchangeToken({ ...input, redirect_uri: callback });
    assert.ok(token.access_token);
  });

  it('returns invalid_grant when a code expires between validation and consumption', async () => {
    const { service, user, exchangeToken, grants } = await createFixture({ expireOnConsume: true });
    const { client, authorization } = await begin(service);
    const redirect = new URL(await service.approveAuthenticated(authorization.ticket, user));
    await assert.rejects(
      () =>
        exchangeToken({
          grant_type: 'authorization_code',
          client_id: client.client_id,
          resource: RESOURCE,
          code: redirect.searchParams.get('code'),
          code_verifier: VERIFIER,
          redirect_uri: client.redirect_uris[0],
        }),
      (error: unknown) =>
        error instanceof OAuthError && error.status === 400 && error.code === 'invalid_grant',
    );
    assert.deepEqual(
      [...grants.values()].map((grant) => grant.type),
      [OAuthGrantType.CODE],
    );
  });

  it('issues a user-bound bearer after explicit consent and PKCE verification', async () => {
    const { service, user, exchangeToken } = await createFixture();
    const { client, authorization } = await begin(service);
    const redirect = new URL(
      await service.approve(authorization.ticket, true, user.email, 'password'),
    );
    assert.equal(redirect.searchParams.get('state'), 'csrf-state');
    const code = redirect.searchParams.get('code');
    assert.ok(code);
    const token = await exchangeToken({
      grant_type: 'authorization_code',
      client_id: client.client_id,
      code,
      code_verifier: VERIFIER,
      redirect_uri: client.redirect_uris[0],
      resource: RESOURCE,
    });
    assert.ok(token.access_token);
    assert.ok(token.refresh_token);
    const verified = await service.authenticate('Bearer ' + token.access_token);
    assert.equal(verified.user.id, user.id);
    assert.equal(verified.scope.has('mcp:write'), true);
    await assert.rejects(
      () => service.authenticate('Bearer ' + token.refresh_token),
      UnauthorizedException,
    );
    await assert.rejects(
      () =>
        exchangeToken({
          grant_type: 'authorization_code',
          client_id: client.client_id,
          code,
          code_verifier: VERIFIER,
          redirect_uri: client.redirect_uris[0],
          resource: RESOURCE,
        }),
      (error: unknown) => error instanceof OAuthError && error.code === 'invalid_grant',
    );
    const rotated = await exchangeToken({
      grant_type: 'refresh_token',
      client_id: client.client_id,
      refresh_token: token.refresh_token,
      resource: RESOURCE,
    });
    assert.notEqual(rotated.access_token, token.access_token);
    await service.revoke(client.client_id, rotated.access_token);
    await assert.rejects(
      () => service.authenticate('Bearer ' + rotated.access_token),
      UnauthorizedException,
    );
  });

  it('revokes the access and rotated refresh tokens when any family token is revoked', async () => {
    const { service, user, exchangeToken } = await createFixture();
    const { client, authorization } = await begin(service);
    const redirect = new URL(
      await service.approve(authorization.ticket, true, user.email, 'password'),
    );
    const initial = await exchangeToken({
      grant_type: 'authorization_code',
      client_id: client.client_id,
      code: redirect.searchParams.get('code'),
      code_verifier: VERIFIER,
      redirect_uri: client.redirect_uris[0],
      resource: RESOURCE,
    });
    const rotated = await exchangeToken({
      grant_type: 'refresh_token',
      client_id: client.client_id,
      refresh_token: initial.refresh_token,
      resource: RESOURCE,
    });

    // This refresh token has already been spent, but still belongs to the family.
    assert.ok(initial.refresh_token);
    await service.revoke(client.client_id, initial.refresh_token);
    await assert.rejects(
      () => service.authenticate('Bearer ' + initial.access_token),
      UnauthorizedException,
    );
    await assert.rejects(
      () => service.authenticate('Bearer ' + rotated.access_token),
      UnauthorizedException,
    );
    await assert.rejects(
      () =>
        exchangeToken({
          grant_type: 'refresh_token',
          client_id: client.client_id,
          refresh_token: rotated.refresh_token,
          resource: RESOURCE,
        }),
      (error: unknown) => error instanceof OAuthError && error.code === 'invalid_grant',
    );
    assert.deepEqual(await service.listConnectedApps(user.id), []);
  });

  it('does not revoke another client when given a token from a different client', async () => {
    const { service, user, exchangeToken } = await createFixture();
    const { client, authorization } = await begin(service);
    const redirect = new URL(
      await service.approve(authorization.ticket, true, user.email, 'password'),
    );
    const token = await exchangeToken({
      grant_type: 'authorization_code',
      client_id: client.client_id,
      code: redirect.searchParams.get('code'),
      code_verifier: VERIFIER,
      redirect_uri: client.redirect_uris[0],
      resource: RESOURCE,
    });
    const other = await service.register({
      client_name: 'Another client',
      redirect_uris: ['http://localhost:9999/callback'],
    });
    assert.ok(token.refresh_token);
    await service.revoke(other.client_id, token.refresh_token);
    assert.equal((await service.authenticate('Bearer ' + token.access_token)).user.id, user.id);
    await assert.rejects(
      () => service.revoke('not-a-uuid', token.access_token),
      (error: unknown) => error instanceof OAuthError && error.code === 'invalid_client',
    );
  });

  it('revokes all tokens in a family after refresh-token reuse', async () => {
    const { service, user, exchangeToken } = await createFixture();
    const { client, authorization } = await begin(service);
    const redirect = new URL(
      await service.approve(authorization.ticket, true, user.email, 'password'),
    );
    const initial = await exchangeToken({
      grant_type: 'authorization_code',
      client_id: client.client_id,
      code: redirect.searchParams.get('code'),
      code_verifier: VERIFIER,
      redirect_uri: client.redirect_uris[0],
      resource: RESOURCE,
    });
    const rotated = await exchangeToken({
      grant_type: 'refresh_token',
      client_id: client.client_id,
      refresh_token: initial.refresh_token,
      resource: RESOURCE,
    });
    await assert.rejects(
      () =>
        exchangeToken({
          grant_type: 'refresh_token',
          client_id: client.client_id,
          refresh_token: initial.refresh_token,
          resource: RESOURCE,
        }),
      (error: unknown) => error instanceof OAuthError && error.code === 'invalid_grant',
    );
    await assert.rejects(
      () => service.authenticate('Bearer ' + rotated.access_token),
      UnauthorizedException,
    );
    assert.deepEqual(await service.listConnectedApps(user.id), []);
  });

  it('invalidates access and refresh tokens on an account credential change', async () => {
    const { service, user, invalidateCredentials, exchangeToken } = await createFixture();
    const { client, authorization } = await begin(service);
    const redirect = new URL(
      await service.approve(authorization.ticket, true, user.email, 'password'),
    );
    const initial = await exchangeToken({
      grant_type: 'authorization_code',
      client_id: client.client_id,
      code: redirect.searchParams.get('code'),
      code_verifier: VERIFIER,
      redirect_uri: client.redirect_uris[0],
      resource: RESOURCE,
    });
    invalidateCredentials();
    await assert.rejects(
      () => service.authenticate('Bearer ' + initial.access_token),
      UnauthorizedException,
    );
    await assert.rejects(
      () =>
        exchangeToken({
          grant_type: 'refresh_token',
          client_id: client.client_id,
          refresh_token: initial.refresh_token,
          resource: RESOURCE,
        }),
      (error: unknown) => error instanceof OAuthError && error.code === 'invalid_grant',
    );
  });

  it('lists and disconnects only the authenticated customers clients', async () => {
    const { service, user, exchangeToken } = await createFixture();
    const { client, authorization } = await begin(service);
    const redirect = new URL(
      await service.approve(authorization.ticket, true, user.email, 'password'),
    );
    const token = await exchangeToken({
      grant_type: 'authorization_code',
      client_id: client.client_id,
      code: redirect.searchParams.get('code'),
      code_verifier: VERIFIER,
      redirect_uri: client.redirect_uris[0],
      resource: RESOURCE,
    });
    assert.deepEqual(await service.listConnectedApps('someone-else'), []);
    assert.deepEqual(await service.listConnectedApps(user.id), [
      { clientId: client.client_id, clientName: 'AI test' },
    ]);
    await service.revokeConnectedApp(user.id, client.client_id);
    await assert.rejects(
      () => service.authenticate('Bearer ' + token.access_token),
      UnauthorizedException,
    );
    assert.deepEqual(await service.listConnectedApps(user.id), []);
  });

  it('does not issue a token for another resource or a missing consent', async () => {
    const { service, user } = await createFixture();
    const { client, authorization } = await begin(service);
    await assert.rejects(
      () =>
        service.authorize({
          response_type: 'code',
          client_id: client.client_id,
          redirect_uri: client.redirect_uris[0],
          code_challenge: CHALLENGE,
          code_challenge_method: 'S256',
          resource: 'https://evil.example/mcp',
        }),
      (error: unknown) => error instanceof OAuthError && error.code === 'invalid_target',
    );
    const redirect = new URL(await service.approve(authorization.ticket, false, '', ''));
    assert.equal(redirect.searchParams.get('error'), 'access_denied');
    assert.equal(redirect.searchParams.get('code'), null);
    await assert.rejects(
      () => service.approve(authorization.ticket, true, user.email, 'password'),
      (error: unknown) => error instanceof OAuthError,
    );
  });

  it('rejects unsafe callback schemes', async () => {
    const { service } = await createFixture();
    await assert.rejects(
      () =>
        service.register({
          client_name: 'Unsafe',
          redirect_uris: ['http://attacker.example/callback'],
        }),
      (error: unknown) => error instanceof OAuthError && error.code === 'invalid_client_metadata',
    );
  });

  it('cannot authenticate an expired access grant', async () => {
    const { service, grants } = await createFixture();
    const token = 'x'.repeat(43);
    const grant = Object.assign(new OAuthGrant(), {
      tokenHash: hash(token),
      type: OAuthGrantType.ACCESS,
      clientId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      userId: USER_ID,
      resource: RESOURCE,
      scope: 'mcp:read',
      redirectUri: null,
      codeChallenge: null,
      state: null,
      authVersion: 0,
      familyId: null,
      usedAt: null,
      expiresAt: new Date(Date.now() - 1000),
    });
    grants.set(grant.tokenHash, grant);
    await assert.rejects(() => service.authenticate('Bearer ' + token), UnauthorizedException);
  });
});
