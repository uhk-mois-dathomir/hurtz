import { mcpAuthMetadataRouter } from '@modelcontextprotocol/express';
import { buildOAuthProtectedResourceMetadata } from '@modelcontextprotocol/server';
import { ConflictException, type Logger, UnauthorizedException } from '@nestjs/common';
import type { Express, Request, Response } from 'express';
import { z } from 'zod';

import { AUTH_COOKIE_NAME, readSessionCookie } from '../auth/security/session-cookie';
import type { AuthService } from '../auth/services/auth.service';
import type { AuthenticatedUser } from '../auth/types/authenticated-user';
import {
  OAUTH_OPAQUE_TOKEN_PATTERN,
  OAUTH_SCOPES,
  OAuthError,
  type OAuthService,
} from './services/oauth.service';
import {
  oauthHtmlCsp,
  renderOAuthConsentPage,
  renderOAuthRegistrationConflict,
  renderOAuthRegistrationPage,
  resolveOAuthLanguage,
} from './views/oauth-pages';

const oauthAccountRegistrationSchema = z.object({
  ticket: z.string().regex(OAUTH_OPAQUE_TOKEN_PATTERN),
  fullName: z.string().trim().min(2).max(120),
  email: z.email().max(254),
  password: z.string().min(10).max(128),
});

export interface OAuthRoutesOptions {
  readonly publicMcpUrl: string;
  readonly oauthIssuer: string;
  readonly authCookieSecure: boolean;
  readonly oauth: OAuthService;
  readonly authService: AuthService;
  readonly logger: Logger;
}

export function registerOAuthRoutes(expressApp: Express, options: OAuthRoutesOptions): void {
  const { publicMcpUrl, oauthIssuer, authCookieSecure, oauth, authService, logger } = options;
  const resource = publicMcpUrl.replace(/\/$/, '');
  const issuer = oauthIssuer.replace(/\/$/, '');
  const authorizationMetadata = {
    issuer,
    authorization_endpoint: issuer + '/oauth/authorize',
    token_endpoint: issuer + '/oauth/token',
    registration_endpoint: issuer + '/oauth/register',
    revocation_endpoint: issuer + '/oauth/revoke',
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    scopes_supported: [...OAUTH_SCOPES],
  };
  const metadataOptions = {
    oauthMetadata: authorizationMetadata,
    resourceServerUrl: new URL(resource),
    scopesSupported: ['mcp:read', 'mcp:write'],
  };
  expressApp.use(mcpAuthMetadataRouter(metadataOptions));
  // Retain the root discovery alias used by existing clients.
  expressApp.get(
    '/.well-known/oauth-protected-resource',
    (_request: Request, response: Response) => {
      response.json(buildOAuthProtectedResourceMetadata(metadataOptions));
    },
  );

  const handleOAuthError = (error: unknown, response: Response): void => {
    if (error instanceof OAuthError) {
      response.status(error.status).json({ error: error.code }); // Standard OAuth error identifiers must remain unchanged.
    } else if (error instanceof UnauthorizedException) {
      response.status(401).json({ error: 'invalid_credentials' });
    } else {
      logger.error('OAuth flow failed', error instanceof Error ? error.stack : undefined);
      response.status(500).json({ error: 'server_error' });
    }
  };
  // OAuth pages use the same visual language as the React frontend, while
  // remaining script-free and independent of Vite assets.
  const getOAuthLanguage = (request: Request) => {
    const query = request.query.lang;
    const body: unknown = request.body;
    const posted =
      typeof body === 'object' && body !== null && 'lang' in body ? body.lang : undefined;
    return resolveOAuthLanguage({
      query,
      posted,
      cookieHeader: request.headers.cookie,
      browserLanguage: request.acceptsLanguages('cs', 'en'),
    });
  };
  const setOAuthHtmlHeaders = (response: Response, redirectOrigin?: string) => {
    response.setHeader('cache-control', 'no-store');
    response.setHeader('content-security-policy', oauthHtmlCsp(redirectOrigin));
    response.setHeader('referrer-policy', 'same-origin');
    response.type('html');
  };
  const findSessionUser = async (request: Request): Promise<AuthenticatedUser | null> => {
    const token = readSessionCookie(request.headers.cookie);
    if (token === null) return null;
    try {
      return await authService.authenticate(token);
    } catch {
      return null;
    }
  };

  expressApp.post('/oauth/register', async (request: Request, response: Response) => {
    try {
      const client = await oauth.register(request.body);
      response.status(201).json(client);
    } catch (error: unknown) {
      handleOAuthError(error, response);
    }
  });
  expressApp.get('/oauth/authorize', async (request: Request, response: Response) => {
    try {
      const details = await oauth.authorize(request.query);
      setOAuthHtmlHeaders(response, details.redirectOrigin);
      response.send(
        renderOAuthConsentPage({
          language: getOAuthLanguage(request),
          pageUrl: request.originalUrl,
          ticket: details.ticket,
          clientName: details.clientName,
          scope: details.scope,
          accountEmail: (await findSessionUser(request))?.email ?? null,
        }),
      );
    } catch (error: unknown) {
      handleOAuthError(error, response);
    }
  });
  expressApp.get('/oauth/register', async (request: Request, response: Response) => {
    try {
      const ticket = request.query.ticket;
      if (typeof ticket !== 'string') throw new OAuthError('invalid_request');
      const authorization = await oauth.getPendingAuthorization(ticket);
      setOAuthHtmlHeaders(response);
      response.send(
        renderOAuthRegistrationPage({
          language: getOAuthLanguage(request),
          ticket,
          clientName: authorization.clientName,
          scope: authorization.scope,
        }),
      );
    } catch (error: unknown) {
      handleOAuthError(error, response);
    }
  });

  expressApp.post('/oauth/register-account', async (request: Request, response: Response) => {
    try {
      const input = oauthAccountRegistrationSchema.safeParse(request.body);
      if (!input.success) throw new OAuthError('invalid_request');
      const login = await oauth.registerCustomer(input.data.ticket, {
        fullName: input.data.fullName,
        email: input.data.email,
        password: input.data.password,
      });
      response.cookie(AUTH_COOKIE_NAME, login.sessionToken, {
        httpOnly: true,
        secure: authCookieSecure,
        sameSite: 'strict',
        path: '/',
        expires: login.expiresAt,
      });
      response.setHeader('cache-control', 'no-store');
      response.redirect(
        303,
        '/oauth/continue?ticket=' +
          encodeURIComponent(input.data.ticket) +
          '&lang=' +
          getOAuthLanguage(request),
      );
    } catch (error: unknown) {
      if (error instanceof ConflictException) {
        setOAuthHtmlHeaders(response);
        const body: unknown = request.body;
        const ticket =
          typeof body === 'object' &&
          body !== null &&
          'ticket' in body &&
          typeof body.ticket === 'string'
            ? body.ticket
            : '';
        response.status(409).send(
          renderOAuthRegistrationConflict({
            language: getOAuthLanguage(request),
            ticket: OAUTH_OPAQUE_TOKEN_PATTERN.test(ticket) ? ticket : '',
          }),
        );
      } else {
        handleOAuthError(error, response);
      }
    }
  });

  expressApp.get('/oauth/continue', async (request: Request, response: Response) => {
    try {
      const ticket = request.query.ticket;
      if (typeof ticket !== 'string') throw new OAuthError('invalid_request');
      const authorization = await oauth.getPendingAuthorization(ticket);
      const session = readSessionCookie(request.headers.cookie);
      if (session === null) throw new UnauthorizedException('Authentication required');
      const user = await authService.authenticate(session);
      setOAuthHtmlHeaders(response, authorization.redirectOrigin);
      response.send(
        renderOAuthConsentPage({
          language: getOAuthLanguage(request),
          pageUrl: request.originalUrl,
          ticket,
          clientName: authorization.clientName,
          scope: authorization.scope,
          accountEmail: user.email,
          continuing: true,
        }),
      );
    } catch (error: unknown) {
      handleOAuthError(error, response);
    }
  });

  expressApp.post('/oauth/consent', async (request: Request, response: Response) => {
    try {
      const body: unknown = request.body;
      if (typeof body !== 'object' || body === null) throw new OAuthError('invalid_request');
      const form = body as Record<string, unknown>;
      if (typeof form.ticket !== 'string' || form.ticket.length !== 43)
        throw new OAuthError('invalid_request');
      if (form.approved !== 'yes' && form.approved !== 'no')
        throw new OAuthError('invalid_request');
      const approve = form.approved === 'yes';
      const email = typeof form.email === 'string' ? form.email : '';
      const password = typeof form.password === 'string' ? form.password : '';
      const hasCredentials = email !== '' || password !== '';
      if (approve && hasCredentials && (!email.trim() || !password)) {
        throw new OAuthError('invalid_request');
      }

      // Submitted credentials always take precedence over an unrelated browser session.
      // Never silently authorize account A when the user explicitly entered account B.
      let redirect: string;
      if (!approve) {
        redirect = await oauth.approve(form.ticket, false, '', '');
      } else if (hasCredentials) {
        redirect = await oauth.approve(form.ticket, true, email, password);
      } else {
        const session = readSessionCookie(request.headers.cookie);
        if (session === null) throw new UnauthorizedException('Authentication required');
        const user = await authService.authenticate(session);
        redirect = await oauth.approveAuthenticated(form.ticket, user);
      }
      response.redirect(303, redirect);
    } catch (error: unknown) {
      handleOAuthError(error, response);
    }
  });
  expressApp.post('/oauth/token', oauth.createTokenHandler());
  expressApp.post('/oauth/revoke', async (request: Request, response: Response) => {
    try {
      const body: unknown = request.body;
      if (typeof body !== 'object' || body === null) throw new OAuthError('invalid_request');
      const params = body as Record<string, unknown>;
      if (typeof params.client_id !== 'string' || typeof params.token !== 'string')
        throw new OAuthError('invalid_request');
      await oauth.revoke(params.client_id, params.token);
      response.status(200).send();
    } catch (error: unknown) {
      handleOAuthError(error, response);
    }
  });
}
