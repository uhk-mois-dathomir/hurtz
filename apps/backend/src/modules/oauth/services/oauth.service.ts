import { randomBytes, randomUUID } from 'node:crypto';

import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';

import { sha256Hex } from '../../../common/security/hash';
import type { RegisterDto } from '../../auth/dto/register.dto';
import { AuthService, type LoginResult } from '../../auth/services/auth.service';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { OAuthClient } from '../entities/oauth-client.entity';
import { OAuthGrant, OAuthGrantType } from '../entities/oauth-grant.entity';
import { OAuthRepository } from '../repositories/oauth.repository';
import {
  createOAuthTokenHandler,
  OAUTH_OPAQUE_TOKEN_PATTERN,
  OAUTH_SCOPES,
} from './oauth-token-handler';

export { OAUTH_OPAQUE_TOKEN_PATTERN, OAUTH_SCOPES };

const AUTH_REQUEST_TTL_MS = 10 * 60 * 1000;
const AUTH_CODE_TTL_MS = 5 * 60 * 1000;
const SUPPORTED_SCOPE_SET: ReadonlySet<string> = new Set(OAUTH_SCOPES);
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

const authInput = z.object({
  response_type: z.literal('code'),
  client_id: z.uuid(),
  redirect_uri: z.url(),
  code_challenge: z.string().regex(OAUTH_OPAQUE_TOKEN_PATTERN),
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

const secret = (): string => randomBytes(32).toString('base64url');
const scopeAllowed = (value: string): boolean =>
  value.split(' ').every((scope) => SUPPORTED_SCOPE_SET.has(scope));
const safeRedirect = (value: string): boolean => {
  const url = new URL(value);
  return (
    !url.hash &&
    !url.username &&
    !url.password &&
    (url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname)))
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
  readonly clientId: string;
  readonly expiresAt: number;
  readonly resource: string;
}

export interface PendingAuthorization {
  readonly clientName: string;
  readonly scope: string;
  readonly redirectOrigin: string;
}

export interface AuthorizationRequestDetails extends PendingAuthorization {
  readonly ticket: string;
}

export interface ConnectedApp {
  readonly clientId: string;
  readonly clientName: string;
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
    return this.requireUrlConfig('MCP_PUBLIC_URL');
  }

  issuer(): string {
    return this.requireUrlConfig('MCP_OAUTH_ISSUER');
  }

  private requireUrlConfig(key: 'MCP_PUBLIC_URL' | 'MCP_OAUTH_ISSUER'): string {
    const value = this.config.get<string>(key);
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

  async authorize(input: unknown): Promise<AuthorizationRequestDetails> {
    const parsed = authInput.safeParse(input);
    if (!parsed.success) throw new OAuthError('invalid_request');
    const args = parsed.data;
    if (args.resource !== this.resource()) throw new OAuthError('invalid_target');
    const client = await this.repository.findClient(args.client_id);
    if (client === null || !client.redirectUris.includes(args.redirect_uri)) {
      throw new OAuthError('invalid_client');
    }
    const scope = args.scope ?? 'mcp:read';
    if (!scopeAllowed(scope) || !scope.includes('mcp:read')) throw new OAuthError('invalid_scope');
    const ticket = secret();
    await this.repository.saveGrant(
      Object.assign(new OAuthGrant(), {
        tokenHash: sha256Hex(ticket),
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
        expiresAt: new Date(Date.now() + AUTH_REQUEST_TTL_MS),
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
  async getPendingAuthorization(ticket: string): Promise<PendingAuthorization> {
    if (!OAUTH_OPAQUE_TOKEN_PATTERN.test(ticket)) throw new OAuthError('invalid_request');
    const request = await this.repository.findGrant(OAuthGrantType.AUTH_REQUEST, sha256Hex(ticket));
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
    if (!OAUTH_OPAQUE_TOKEN_PATTERN.test(ticket)) throw new OAuthError('invalid_request');

    const authVersion = user === null ? null : await this.auth.getActiveCredentialVersion(user.id);
    if (user !== null && authVersion === null) throw new OAuthError('access_denied');
    return this.txHost.withTransaction(async () => {
      const grant = await this.repository.consumeGrant(
        OAuthGrantType.AUTH_REQUEST,
        sha256Hex(ticket),
      );
      if (grant === null || grant.redirectUri === null) throw new OAuthError('invalid_request');
      const redirect = new URL(grant.redirectUri);
      if (user === null) {
        redirect.searchParams.set('error', 'access_denied');
      } else {
        const code = secret();
        await this.repository.saveGrant(
          Object.assign(new OAuthGrant(), {
            tokenHash: sha256Hex(code),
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
            expiresAt: new Date(Date.now() + AUTH_CODE_TTL_MS),
          }),
        );
        redirect.searchParams.set('code', code);
      }
      if (grant.state !== null) redirect.searchParams.set('state', grant.state);
      return redirect.toString();
    });
  }

  createTokenHandler() {
    return createOAuthTokenHandler(
      this.issuer(),
      this.resource(),
      this.repository,
      this.txHost,
      this.auth,
    );
  }

  async authenticate(header: string | undefined): Promise<OAuthBearer> {
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header ?? '');
    if (match === null || match[1] === undefined) {
      throw new UnauthorizedException('OAuth bearer token required');
    }
    const grant = await this.repository.findGrant(OAuthGrantType.ACCESS, sha256Hex(match[1]));
    if (
      grant === null ||
      grant.expiresAt.getTime() <= Date.now() ||
      grant.resource !== this.resource() ||
      grant.userId === null
    ) {
      throw new UnauthorizedException('Invalid token');
    }
    const [user, version] = await Promise.all([
      this.auth.findActiveUser(grant.userId),
      this.auth.getActiveCredentialVersion(grant.userId),
    ]);
    if (user === null || version === null || version !== grant.authVersion) {
      throw new UnauthorizedException('Token has been revoked');
    }
    return {
      user,
      scope: new Set(grant.scope.split(' ')),
      clientId: grant.clientId,
      expiresAt: grant.expiresAt.getTime() / 1000,
      resource: grant.resource,
    };
  }

  async listConnectedApps(userId: string): Promise<readonly ConnectedApp[]> {
    const clients = await this.repository.listConnectedClients(userId);
    return clients.map(({ clientId, clientName }) => ({ clientId, clientName }));
  }

  async revokeConnectedApp(userId: string, clientId: string): Promise<void> {
    await this.txHost.withTransaction(async () => {
      await this.repository.lockClientForUser(userId, clientId);
      await this.repository.revokeClientForUser(userId, clientId);
    });
  }

  async revoke(clientId: string, token: string): Promise<void> {
    if (!z.uuid().safeParse(clientId).success) throw new OAuthError('invalid_client');
    const client = await this.repository.findClient(clientId);
    if (client === null) throw new OAuthError('invalid_client');

    // Unknown tokens must not disclose whether a grant ever existed.
    if (!OAUTH_OPAQUE_TOKEN_PATTERN.test(token)) return;
    const tokenHash = sha256Hex(token);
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
