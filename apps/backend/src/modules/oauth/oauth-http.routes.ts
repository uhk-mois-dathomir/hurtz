import { resolve } from 'node:path';
import { mcpAuthMetadataRouter } from '@modelcontextprotocol/express';
import { buildOAuthProtectedResourceMetadata } from '@modelcontextprotocol/server';
import { ConflictException, type Logger, UnauthorizedException } from '@nestjs/common';
import type { Express, Request, Response } from 'express';
import { z } from 'zod';

import {
  AUTH_COOKIE_NAME,
  buildSessionCookieOptions,
  readSessionCookie,
} from '../auth/security/session-cookie';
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
  renderOAuthErrorPage,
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

const oauthConsentSchema = z.object({
  ticket: z.string().regex(OAUTH_OPAQUE_TOKEN_PATTERN),
  approved: z.enum(['yes', 'no']),
  email: z.string().optional(),
  password: z.string().optional(),
});

const oauthRevokeSchema = z.object({
  client_id: z.string(),
  token: z.string(),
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
  const assetRoot = resolve(__dirname, '../../../../frontend/public');
  for (const asset of [
    'images/parking.webp',
    'images/garage.webp',
    'images/vintage.webp',
    'fonts/inter-400.ttf',
    'fonts/inter-600.ttf',
    'fonts/barlow-condensed-700.ttf',
  ]) {
    expressApp.get('/oauth/assets/' + asset, (_request: Request, response: Response) => {
      response.sendFile(asset, { root: assetRoot, dotfiles: 'deny', maxAge: '1d' });
    });
  }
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

  const handleOAuthError = (error: unknown, response: Response, request: Request): void => {
    const htmlRoute =
      ['/oauth/authorize', '/oauth/consent', '/oauth/continue', '/oauth/register-account'].includes(
        request.path,
      ) ||
      (request.method === 'GET' && request.path === '/oauth/register');
    if (htmlRoute && request.headers.accept?.includes('text/html')) {
      if (!(error instanceof OAuthError) && !(error instanceof UnauthorizedException))
        logger.error('OAuth flow failed', error instanceof Error ? error.stack : undefined);
      setOAuthHtmlHeaders(response);
      response
        .status(
          error instanceof OAuthError
            ? error.status
            : error instanceof UnauthorizedException
              ? 401
              : 500,
        )
        .send(
          renderOAuthErrorPage(
            getOAuthLanguage(request),
            error instanceof UnauthorizedException
              ? 'credentials'
              : error instanceof OAuthError
                ? 'request'
                : 'server',
          ),
        );
      return;
    }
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
      handleOAuthError(error, response, request);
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
      handleOAuthError(error, response, request);
    }
  });
  expressApp.get('/oauth/consent', async (request: Request, response: Response) => {
    try {
      const ticket = request.query.ticket;
      if (typeof ticket !== 'string' || !OAUTH_OPAQUE_TOKEN_PATTERN.test(ticket))
        throw new OAuthError('invalid_request');
      const pending = await oauth.getPendingAuthorization(ticket);
      setOAuthHtmlHeaders(response, pending.redirectOrigin);
      response.send(
        renderOAuthConsentPage({
          language: getOAuthLanguage(request),
          pageUrl: request.originalUrl,
          ticket,
          clientName: pending.clientName,
          scope: pending.scope,
          accountEmail: (await findSessionUser(request))?.email ?? null,
        }),
      );
    } catch (error: unknown) {
      handleOAuthError(error, response, request);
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
      handleOAuthError(error, response, request);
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
      response.cookie(
        AUTH_COOKIE_NAME,
        login.sessionToken,
        buildSessionCookieOptions(authCookieSecure, login.expiresAt),
      );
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
        handleOAuthError(error, response, request);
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
      handleOAuthError(error, response, request);
    }
  });

  expressApp.post('/oauth/consent', async (request: Request, response: Response) => {
    try {
      const parsed = oauthConsentSchema.safeParse(request.body);
      if (!parsed.success) throw new OAuthError('invalid_request');
      const { ticket, approved, email = '', password = '' } = parsed.data;
      const approve = approved === 'yes';
      const hasCredentials = email !== '' || password !== '';
      if (approve && hasCredentials && (!email.trim() || !password)) {
        throw new OAuthError('invalid_request');
      }

      // Submitted credentials always take precedence over an unrelated browser session.
      // Never silently authorize account A when the user explicitly entered account B.
      let redirect: string;
      if (!approve) {
        redirect = await oauth.approve(ticket, false, '', '');
      } else if (hasCredentials) {
        redirect = await oauth.approve(ticket, true, email, password);
      } else {
        const session = readSessionCookie(request.headers.cookie);
        if (session === null) throw new UnauthorizedException('Authentication required');
        const user = await authService.authenticate(session);
        redirect = await oauth.approveAuthenticated(ticket, user);
      }
      response.redirect(303, redirect);
    } catch (error: unknown) {
      const input = oauthConsentSchema.safeParse(request.body);
      if (error instanceof UnauthorizedException && input.success) {
        try {
          const pending = await oauth.getPendingAuthorization(input.data.ticket);
          const language = getOAuthLanguage(request);
          setOAuthHtmlHeaders(response, pending.redirectOrigin);
          response.status(401).send(
            renderOAuthConsentPage({
              language,
              pageUrl: '/oauth/consent?ticket=' + encodeURIComponent(input.data.ticket),
              ticket: input.data.ticket,
              clientName: pending.clientName,
              scope: pending.scope,
              accountEmail: null,
              errorMessage:
                language === 'cs'
                  ? 'Přihlášení se nezdařilo. Zkontrolujte e-mail a heslo a zkuste to znovu.'
                  : 'Sign-in failed. Check your email and password and try again.',
            }),
          );
          return;
        } catch {
          /* An expired authorization falls back to the protocol error. */
        }
      }
      handleOAuthError(error, response, request);
    }
  });
  expressApp.post('/oauth/token', oauth.createTokenHandler());
  expressApp.post('/oauth/revoke', async (request: Request, response: Response) => {
    try {
      const parsed = oauthRevokeSchema.safeParse(request.body);
      if (!parsed.success) throw new OAuthError('invalid_request');
      await oauth.revoke(parsed.data.client_id, parsed.data.token);
      response.status(200).send();
    } catch (error: unknown) {
      handleOAuthError(error, response, request);
    }
  });
}
