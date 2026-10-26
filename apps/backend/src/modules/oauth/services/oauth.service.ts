import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';

import { AuthService, type LoginResult } from '../../auth/services/auth.service';
import type { RegisterDto } from '../../auth/dto/register.dto';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { OAuthClient } from '../entities/oauth-client.entity';
import { OAuthGrant, OAuthGrantType } from '../entities/oauth-grant.entity';
import { OAuthRepository } from '../repositories/oauth.repository';

const authInput = z.object({
  response_type: z.literal('code'),
  client_id: z.uuid(),
  redirect_uri: z.url(),
  code_challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code_challenge_method: z.literal('S256'),
  resource: z.url(),
  scope: z.string().max(255).optional(),
  state: z.string().max(512).optional(),
});
const registrationInput = z
  .object({
    client_name: z.string().trim().min(1).max(120).default('MCP client'),
    redirect_uris: z.array(z.url()).min(1).max(8),
    token_endpoint_auth_method: z.literal('none').optional(),
  })
  .passthrough();
const tokenInput = z.object({
  grant_type: z.enum(['authorization_code', 'refresh_token']),
  client_id: z.uuid(),
  resource: z.url(),
  code: z.string().optional(),
  code_verifier: z.string().optional(),
  redirect_uri: z.url().optional(),
  refresh_token: z.string().optional(),
});

const hash = (value: string): string => createHash('sha256').update(value).digest('hex');
const secret = (): string => randomBytes(32).toString('base64url');
const scopeAllowed = (value: string): boolean =>
  value.split(' ').every((scope) => ['mcp:read', 'mcp:write', 'offline_access'].includes(scope));
const safeRedirect = (value: string): boolean => {
  const u = new URL(value);
  return (
    !u.hash &&
    !u.username &&
    !u.password &&
    (u.protocol === 'https:' ||
      (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)))
  );
};

export class OAuthError extends Error {
  constructor(
    readonly code: string,
    readonly status = 400,
  ) {
    super(code);
  }
}

export interface OAuthBearer {
  readonly user: AuthenticatedUser;
  readonly scope: ReadonlySet<string>;
}

@Injectable()
export class OAuthService {
  constructor(
    private readonly repository: OAuthRepository,
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  resource(): string {
    const value = this.config.get<string>('MCP_PUBLIC_URL');
    if (value === undefined) throw new OAuthError('server_error', 503);
    return value.replace(/\/$/, '');
  }

  issuer(): string {
    const value = this.config.get<string>('MCP_OAUTH_ISSUER');
    if (value === undefined) throw new OAuthError('server_error', 503);
    return value.replace(/\/$/, '');
  }

  async register(input: unknown) {
    const parsed = registrationInput.safeParse(input);
    if (!parsed.success || parsed.data.redirect_uris.some((uri) => !safeRedirect(uri))) {
      throw new OAuthError('invalid_client_metadata');
    }
    const client = Object.assign(new OAuthClient(), {
      clientId: randomUUID(),
      clientName: parsed.data.client_name,
      redirectUris: [...new Set(parsed.data.redirect_uris)],
    });
    await this.repository.saveClient(client);
    return {
      client_id: client.clientId,
      client_name: client.clientName,
      redirect_uris: client.redirectUris,
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    };
  }

  async authorize(input: unknown) {
    const parsed = authInput.safeParse(input);
    if (!parsed.success) throw new OAuthError('invalid_request');
    const args = parsed.data;
    if (args.resource !== this.resource()) throw new OAuthError('invalid_target');
    const client = await this.repository.findClient(args.client_id);
    if (client === null || !client.redirectUris.includes(args.redirect_uri))
      throw new OAuthError('invalid_client');
    const scope = args.scope ?? 'mcp:read';
    if (!scopeAllowed(scope) || !scope.includes('mcp:read')) throw new OAuthError('invalid_scope');
    const ticket = secret();
    await this.repository.saveGrant(
      Object.assign(new OAuthGrant(), {
        tokenHash: hash(ticket),
        type: OAuthGrantType.AUTH_REQUEST,
        clientId: client.clientId,
        userId: null,
        resource: args.resource,
        scope,
        redirectUri: args.redirect_uri,
        codeChallenge: args.code_challenge,
        authVersion: null,
        familyId: null,
        usedAt: null,
        state: args.state ?? null,
        expiresAt: new Date(Date.now() + 600_000),
      }),
    );
    return {
      ticket,
      clientName: client.clientName,
      scope,
      redirectOrigin: new URL(args.redirect_uri).origin,
    };
  }

  /** Never trust an unverified ticket: only a live authorization request may enter registration. */
  async getPendingAuthorization(ticket: string): Promise<{
    readonly clientName: string;
    readonly scope: string;
    readonly redirectOrigin: string;
  }> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(ticket)) throw new OAuthError('invalid_request');
    const request = await this.repository.findGrant(OAuthGrantType.AUTH_REQUEST, hash(ticket));
    if (
      request === null ||
      request.expiresAt.getTime() <= Date.now() ||
      request.redirectUri === null
    ) {
      throw new OAuthError('invalid_request');
    }
    const client = await this.repository.findClient(request.clientId);
    if (client === null || !client.redirectUris.includes(request.redirectUri)) {
      throw new OAuthError('invalid_request');
    }
    return {
      clientName: client.clientName,
      scope: request.scope,
      redirectOrigin: new URL(request.redirectUri).origin,
    };
  }

  /** Registration creates a normal Hurtz account/session, but never grants OAuth consent. */
  async registerCustomer(ticket: string, registration: RegisterDto): Promise<LoginResult> {
    await this.getPendingAuthorization(ticket);
    return this.auth.register(registration);
  }

  /** The user must approve separately, in the Hurtz browser, after signing up. */
  async approveAuthenticated(ticket: string, user: AuthenticatedUser): Promise<string> {
    return this.finishAuthorization(ticket, user);
  }

  async approve(
    ticket: string,
    approved: boolean,
    email: string,
    password: string,
  ): Promise<string> {
    const user = approved ? await this.auth.authenticateCredentials(email, password) : null;
    return this.finishAuthorization(ticket, user);
  }

  private async finishAuthorization(
    ticket: string,
    user: AuthenticatedUser | null,
  ): Promise<string> {
    if (!/^[A-Za-z0-9_-]{43}$/.test(ticket)) throw new OAuthError('invalid_request');

    const authVersion = user === null ? null : await this.auth.getActiveCredentialVersion(user.id);
    if (user !== null && authVersion === null) throw new OAuthError('access_denied');
    return this.txHost.withTransaction(async () => {
      const grant = await this.repository.consumeGrant(OAuthGrantType.AUTH_REQUEST, hash(ticket));
      if (grant === null || grant.redirectUri === null) throw new OAuthError('invalid_request');
      const redirect = new URL(grant.redirectUri);
      if (user === null) redirect.searchParams.set('error', 'access_denied');
      else {
        const code = secret();
        await this.repository.saveGrant(
          Object.assign(new OAuthGrant(), {
            tokenHash: hash(code),
            type: OAuthGrantType.CODE,
            clientId: grant.clientId,
            userId: user.id,
            resource: grant.resource,
            scope: grant.scope,
            redirectUri: grant.redirectUri,
            codeChallenge: grant.codeChallenge,
            authVersion,
            familyId: null,
            usedAt: null,
            state: null,
            expiresAt: new Date(Date.now() + 300_000),
          }),
        );
        redirect.searchParams.set('code', code);
      }
      if (grant.state !== null) redirect.searchParams.set('state', grant.state);
      return redirect.toString();
    });
  }

  async token(input: unknown) {
    const parsed = tokenInput.safeParse(input);
    if (!parsed.success || parsed.data.resource !== this.resource())
      throw new OAuthError('invalid_request');
    const args = parsed.data;
    const client = await this.repository.findClient(args.client_id);
    if (client === null) throw new OAuthError('invalid_client');
    const issued = await this.txHost.withTransaction(async () => {
      const isCode = args.grant_type === 'authorization_code';
      const value = isCode ? args.code : args.refresh_token;
      if (value === undefined) throw new OAuthError('invalid_request');
      const grant = await this.repository.consumeGrant(
        isCode ? OAuthGrantType.CODE : OAuthGrantType.REFRESH,
        hash(value),
      );
      if (
        grant === null ||
        grant.clientId !== client.clientId ||
        grant.resource !== this.resource() ||
        grant.userId === null
      )
        throw new OAuthError('invalid_grant');
      if (isCode) {
        if (
          !args.code_verifier ||
          !/^[A-Za-z0-9._~-]{43,128}$/.test(args.code_verifier) ||
          args.redirect_uri !== grant.redirectUri ||
          grant.codeChallenge === null
        )
          throw new OAuthError('invalid_grant');
        const challenge = createHash('sha256').update(args.code_verifier).digest('base64url');
        const expected = Buffer.from(grant.codeChallenge);
        const received = Buffer.from(challenge);
        if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
          throw new OAuthError('invalid_grant');
        }
      }
      const version = await this.auth.getActiveCredentialVersion(grant.userId);
      if (version === null || grant.authVersion !== version) throw new OAuthError('invalid_grant');
      if (!isCode && grant.usedAt !== null) {
        // Commit the revocation; raising here would roll back the deletion.
        if (grant.familyId === null)
          await this.repository.revokeClientForUser(grant.userId, grant.clientId);
        else await this.repository.revokeFamily(grant.familyId, grant.userId, grant.clientId);
        return { replayed: true as const };
      }
      const familyId = isCode ? randomUUID() : (grant.familyId ?? randomUUID());
      const access = secret();
      await this.repository.saveGrant(
        Object.assign(new OAuthGrant(), {
          tokenHash: hash(access),
          type: OAuthGrantType.ACCESS,
          clientId: client.clientId,
          userId: grant.userId,
          resource: grant.resource,
          scope: grant.scope,
          redirectUri: null,
          codeChallenge: null,
          state: null,
          authVersion: version,
          familyId,
          usedAt: null,
          expiresAt: new Date(Date.now() + 3_600_000),
        }),
      );
      const result: {
        access_token: string;
        token_type: string;
        expires_in: number;
        scope: string;
        refresh_token?: string;
      } = { access_token: access, token_type: 'Bearer', expires_in: 3600, scope: grant.scope };
      if (grant.scope.split(' ').includes('offline_access')) {
        const refresh = secret();
        await this.repository.saveGrant(
          Object.assign(new OAuthGrant(), {
            tokenHash: hash(refresh),
            type: OAuthGrantType.REFRESH,
            clientId: client.clientId,
            userId: grant.userId,
            resource: grant.resource,
            scope: grant.scope,
            redirectUri: null,
            codeChallenge: null,
            state: null,
            authVersion: version,
            familyId,
            usedAt: null,
            expiresAt: new Date(Date.now() + 30 * 86_400_000),
          }),
        );
        result.refresh_token = refresh;
      }
      return { replayed: false as const, result };
    });
    if (issued.replayed) throw new OAuthError('invalid_grant');
    return issued.result;
  }

  async authenticate(header: string | undefined): Promise<OAuthBearer> {
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header ?? '');
    if (match === null || match[1] === undefined)
      throw new UnauthorizedException('OAuth bearer token required');
    const grant = await this.repository.findGrant(OAuthGrantType.ACCESS, hash(match[1]));
    if (
      grant === null ||
      grant.expiresAt.getTime() <= Date.now() ||
      grant.resource !== this.resource() ||
      grant.userId === null
    )
      throw new UnauthorizedException('Invalid token');
    const [user, version] = await Promise.all([
      this.auth.findActiveUser(grant.userId),
      this.auth.getActiveCredentialVersion(grant.userId),
    ]);
    if (user === null || version === null || version !== grant.authVersion) {
      throw new UnauthorizedException('Token has been revoked');
    }
    return { user, scope: new Set(grant.scope.split(' ')) };
  }

  async listConnectedApps(
    userId: string,
  ): Promise<readonly { clientId: string; clientName: string }[]> {
    const clients = await this.repository.listConnectedClients(userId);
    return clients.map(({ clientId, clientName }) => ({ clientId, clientName }));
  }

  async revokeConnectedApp(userId: string, clientId: string): Promise<void> {
    await this.repository.revokeClientForUser(userId, clientId);
  }

  async revoke(clientId: string, token: string): Promise<void> {
    if (!z.uuid().safeParse(clientId).success) throw new OAuthError('invalid_client');
    const client = await this.repository.findClient(clientId);
    if (client === null) throw new OAuthError('invalid_client');

    // Unknown tokens must not disclose whether a grant ever existed.
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return;
    const tokenHash = hash(token);
    await this.txHost.withTransaction(async () => {
      for (const type of [OAuthGrantType.ACCESS, OAuthGrantType.REFRESH]) {
        const grant = await this.repository.findGrantForUpdate(type, tokenHash);
        if (grant === null || grant.clientId !== client.clientId) continue;

        // A refresh token can already have been rotated. Revoke its entire
        // family, including issued access tokens, instead of this row alone.
        if (grant.familyId !== null && grant.userId !== null) {
          await this.repository.revokeFamily(grant.familyId, grant.userId, grant.clientId);
        } else {
          await this.repository.deleteGrant(type, tokenHash);
        }
        return;
      }
    });
  }

  cleanupExpired(now = new Date()): Promise<number> {
    return this.repository.deleteExpired(now);
  }

  cleanupOrphanedClients(cutoff: Date, limit: number): Promise<number> {
    return this.repository.deleteOrphanedClients(cutoff, limit);
  }
}
