import { AsyncLocalStorage } from 'node:async_hooks';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { TransactionHost } from '@nestjs-cls/transactional';
import type { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Logger } from '@nestjs/common';
import Provider, { errors, type Adapter, type AdapterPayload } from 'oidc-provider';
import { z } from 'zod';

import { sha256Hex } from '../../../common/security/hash';
import type { AuthService } from '../../auth/services/auth.service';
import type { OAuthClient } from '../entities/oauth-client.entity';
import { OAuthGrant, OAuthGrantType } from '../entities/oauth-grant.entity';
import type { OAuthRepository } from '../repositories/oauth.repository';

export const OAUTH_OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const OAUTH_SCOPES = ['mcp:read', 'mcp:write', 'offline_access'] as const;

const ACCESS_TOKEN_TTL_SECONDS = 3600;
const REFRESH_TOKEN_TTL_SECONDS = 30 * 86_400;
const tokenPath = '/oauth/token';
const pkceVerifier = z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/);
const tokenInput = z.object({
  grant_type: z.enum(['authorization_code', 'refresh_token']),
  client_id: z.uuid(),
  resource: z.url(),
  code: z.string().optional(),
  code_verifier: z.string().optional(),
  redirect_uri: z.url().optional(),
  refresh_token: z.string().optional(),
});

interface Exchange {
  readonly source: OAuthGrant;
  readonly client: OAuthClient;
  readonly accountId: string;
  readonly familyId: string;
  didRevokeFamily: boolean;
}

function findModel(
  model: string,
  id: string,
  resource: string,
  current: Exchange | undefined,
): AdapterPayload | undefined {
  if (current === undefined) return undefined;
  const { source, accountId, familyId, client } = current;
  if (model === 'Client') {
    if (client.clientId !== id) return undefined;
    return {
      client_id: client.clientId,
      client_name: client.clientName,
      redirect_uris: client.redirectUris.map((uri) => {
        // Older registrations could include an empty fragment. The provider
        // validates this metadata, then compares the code's original URI exactly.
        const redirect = new URL(uri);
        redirect.hash = '';
        return redirect.href;
      }),
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    };
  }
  const payload = {
    jti: id,
    kind: model,
    accountId,
    clientId: source.clientId,
    exp: Math.ceil(source.expiresAt.getTime() / 1000),
  };
  // Hurtz stores the approved scopes on the source row, so the provider
  // can read a grant without creating a second persistent record.
  if (model === 'Grant' && id === familyId) {
    const grant = { ...payload, resources: { [resource]: source.scope } };
    return grant;
  }
  const sourceModel = source.type === OAuthGrantType.CODE ? 'AuthorizationCode' : 'RefreshToken';
  if (model !== sourceModel || sha256Hex(id) !== source.tokenHash) return undefined;
  return {
    ...payload,
    grantId: familyId,
    resource,
    scope: source.scope,
    consumed: source.usedAt === null ? undefined : Math.floor(source.usedAt.getTime() / 1000),
    redirectUri: source.redirectUri ?? undefined,
    codeChallenge: source.codeChallenge ?? undefined,
    codeChallengeMethod: source.codeChallenge === null ? undefined : 'S256',
  };
}

export function createOAuthTokenHandler(
  issuer: string,
  resource: string,
  repository: OAuthRepository,
  txHost: TransactionHost<TransactionalAdapterTypeOrm>,
  auth: AuthService,
): (request: IncomingMessage, response: ServerResponse) => Promise<void> {
  const exchange = new AsyncLocalStorage<Exchange>();
  const logger = new Logger('OAuthToken');
  const rollback = new Error('Rollback OAuth exchange');

  const provider = new Provider(issuer, {
    adapter: (model: string): Adapter => ({
      find: (id) => Promise.resolve(findModel(model, id, resource, exchange.getStore())),
      async upsert(id, payload: AdapterPayload) {
        const current = exchange.getStore();
        if (
          current === undefined ||
          payload.exp === undefined ||
          (model !== 'AccessToken' && model !== 'RefreshToken')
        ) {
          throw new Error('Unexpected OAuth token write');
        }
        await repository.saveGrant(
          Object.assign(new OAuthGrant(), {
            tokenHash: sha256Hex(id),
            type: model === 'AccessToken' ? OAuthGrantType.ACCESS : OAuthGrantType.REFRESH,
            clientId: current.source.clientId,
            userId: current.accountId,
            resource,
            scope: payload.scope ?? '',
            authVersion: current.source.authVersion,
            familyId: current.familyId,
            usedAt: null,
            redirectUri: null,
            codeChallenge: null,
            state: null,
            expiresAt: new Date(payload.exp * 1000),
          }),
        );
      },
      async consume(id) {
        const current = exchange.getStore();
        if (current === undefined || sha256Hex(id) !== current.source.tokenHash) {
          throw new Error('Unexpected OAuth token consumption');
        }
        const consumed = await repository.consumeGrant(
          current.source.type,
          current.source.tokenHash,
        );
        if (consumed === null) throw new errors.InvalidGrant('grant expired during exchange');
      },
      // On refresh replay the provider destroys the spent token and revokes the
      // grant. The latter removes all rows together, including the spent token.
      async destroy() {},
      async revokeByGrantId(id) {
        const current = exchange.getStore();
        if (model !== 'RefreshToken' || current === undefined || current.familyId !== id) return;
        const { source, accountId } = current;
        if (source.familyId === null) {
          await repository.revokeClientForUser(accountId, source.clientId);
        } else {
          await repository.revokeFamily(source.familyId, accountId, source.clientId);
        }
        current.didRevokeFamily = true;
      },
      async findByUid() {},
      async findByUserCode() {},
    }),
    routes: { token: tokenPath },
    // The provider validates signing metadata even for an opaque-token-only route.
    // No signed tokens or JWKS are exposed, so the key can be process-local.
    jwks: {
      keys: [
        generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ format: 'jwk' }),
      ],
    },
    cookies: { keys: [randomUUID()] },
    features: {
      devInteractions: { enabled: false },
      userinfo: { enabled: false },
      resourceIndicators: {
        enabled: true,
        getResourceServerInfo: () => ({ scope: OAUTH_SCOPES.join(' ') }),
      },
    },
    clientAuthMethods: ['none'],
    scopes: [...OAUTH_SCOPES],
    pkce: { required: () => true },
    formats: { bitsOfOpaqueRandomness: 256 },
    ttl: { AccessToken: ACCESS_TOKEN_TTL_SECONDS, RefreshToken: REFRESH_TOKEN_TTL_SECONDS },
    rotateRefreshToken: true,
    issueRefreshToken: (_ctx, _client, source) => source.scopes.has('offline_access'),
    findAccount: (_ctx, accountId) => ({ accountId, claims: () => ({ sub: accountId }) }),
  });

  provider.on('server_error', (_ctx, error) => {
    logger.error('OAuth provider failed', error.stack);
  });

  provider.use(async (ctx, next) => {
    ctx.set('cache-control', 'no-store');
    ctx.set('pragma', 'no-cache');
    const request = ctx.req;
    const input = tokenInput.safeParse('body' in request ? request.body : undefined);
    if (!input.success || input.data.resource !== resource) {
      ctx.status = 400;
      ctx.body = { error: 'invalid_request' };
      return;
    }
    const args = input.data;
    const isCode = args.grant_type === 'authorization_code';
    const value = isCode ? args.code : args.refresh_token;
    if (value === undefined) {
      ctx.status = 400;
      ctx.body = { error: 'invalid_request' };
      return;
    }
    try {
      const client = await repository.findClient(args.client_id);
      if (client === null) {
        ctx.status = 400;
        ctx.body = { error: 'invalid_client' };
        return;
      }
      await txHost.withTransaction(async () => {
        const type = isCode ? OAuthGrantType.CODE : OAuthGrantType.REFRESH;
        const source = await repository.findGrantForUpdate(type, sha256Hex(value));
        if (
          source === null ||
          source.expiresAt.getTime() <= Date.now() ||
          source.clientId !== args.client_id ||
          source.resource !== resource ||
          source.userId === null ||
          source.authVersion === null ||
          (isCode &&
            (source.codeChallenge === null ||
              args.redirect_uri === undefined ||
              !pkceVerifier.safeParse(args.code_verifier).success)) ||
          source.authVersion !== (await auth.getActiveCredentialVersion(source.userId))
        ) {
          ctx.status = 400;
          ctx.body = { error: 'invalid_grant' };
          return;
        }
        const current = {
          source,
          client,
          accountId: source.userId,
          familyId: source.familyId ?? randomUUID(),
          didRevokeFamily: false,
        };
        // Express has parsed the request already. Keep the JSON input accepted
        // by Hurtz and hand the provider only the supported token parameters.
        Object.assign(request, { body: args });
        request.headers['content-type'] = 'application/x-www-form-urlencoded';
        // The token endpoint returns OAuth errors as JSON for every client.
        request.headers.accept = 'application/json';
        ctx.path = tokenPath;
        await exchange.run(current, next);
        if (ctx.status !== 200 && !(ctx.status === 400 && current.didRevokeFamily)) {
          throw rollback;
        }
      });
    } catch (error: unknown) {
      if (error === rollback && ctx.status < 500) return;
      if (error !== rollback) {
        logger.error(
          'OAuth token exchange failed',
          error instanceof Error ? error.stack : undefined,
        );
      }
      ctx.status = 500;
      ctx.body = { error: 'server_error' };
    }
  });

  const handle = provider.callback();
  return async (request, response) => {
    await handle(request, response);
  };
}
