import { PostgresRateLimiter } from './common/security/postgres-rate-limiter';
import { randomUUID } from 'node:crypto';

import { ConflictException, Logger, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { z } from 'zod';
import { DataSource } from 'typeorm';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';

import { AppModule } from './app.module';
import { seedDemoFleet } from './database/seeds/seed-demo-fleet';
import { ProblemDetailsFilter } from './common/filters/problem-details.filter';
import { ValidationProblemException } from './common/validation/validation-problem';
import {
  createOriginProtectionMiddleware,
  parseAllowedOrigins,
} from './common/security/origin-policy';
import { createRateLimitMiddleware, type RateLimitRule } from './common/security/rate-limit';
import { AUTH_COOKIE_NAME } from './modules/auth/guards/auth.guard';
import { AuthService } from './modules/auth/services/auth.service';
import type { AuthenticatedUser } from './modules/auth/types/authenticated-user';
import { RequestAuthContextService } from './modules/auth/services/request-auth-context.service';
import { McpService } from './modules/mcp/services/mcp.service';
import { OAuthService, OAuthError } from './modules/oauth/services/oauth.service';

const MINUTE_MS = 60_000;

/**
 * Public API, credentials and MCP transport. Paths include
 * the `api` global prefix because the limiter runs as Express middleware, ahead
 * of Nest routing, so it also covers the hand-registered OAuth routes.
 */
const RATE_LIMIT_RULES: readonly RateLimitRule[] = [
  { method: 'GET', path: '/api/weather', includeChildren: true, limit: 30, windowMs: MINUTE_MS },
  { method: 'POST', path: '/api/reservations/quote', limit: 30, windowMs: MINUTE_MS },
  { method: 'GET', path: '/api/reservations/availability', limit: 60, windowMs: MINUTE_MS },
  { method: 'GET', path: '/api/vehicles', includeChildren: true, limit: 120, windowMs: MINUTE_MS },
  { method: 'GET', path: '/api/branches', includeChildren: true, limit: 120, windowMs: MINUTE_MS },
  { method: 'POST', path: '/api/auth/login', limit: 20, windowMs: 5 * MINUTE_MS },
  { method: 'POST', path: '/api/auth/register', limit: 30, windowMs: 15 * MINUTE_MS },
  { method: 'POST', path: '/api/auth/change-password', limit: 20, windowMs: 15 * MINUTE_MS },
  // Consent accepts Hurtz credentials, so it needs the same budget as login.
  { method: 'POST', path: '/oauth/consent', limit: 20, windowMs: 5 * MINUTE_MS },
  { method: 'POST', path: '/oauth/register-account', limit: 30, windowMs: 15 * MINUTE_MS },
  // Open dynamic client registration is unauthenticated by design (RFC 7591).
  { method: 'POST', path: '/oauth/register', limit: 20, windowMs: 60 * MINUTE_MS },
  { method: 'POST', path: '/oauth/token', limit: 120, windowMs: 5 * MINUTE_MS },
  // AI hosts can share an egress IP. This coarse ceiling allows bursts and
  // handshakes; actual MCP tool calls have separate per-account budgets.
  { method: 'POST', path: '/mcp', limit: 1200, windowMs: MINUTE_MS },
  { method: 'GET', path: '/mcp', limit: 1200, windowMs: MINUTE_MS },
  { method: 'DELETE', path: '/mcp', limit: 1200, windowMs: MINUTE_MS },
];

function sendProblem(response: Response, request: Request, status: number, detail: string): void {
  response.status(status).type('application/problem+json').json({
    type: 'about:blank',
    title: 'Request failed',
    status,
    detail,
    instance: request.originalUrl,
    requestId: request.requestId,
  });
}

function readCookie(cookieHeader: string | undefined, name: string): string | null {
  if (cookieHeader === undefined) {
    return null;
  }

  for (const pair of cookieHeader.split(';')) {
    const [rawName, ...rawValue] = pair.trim().split('=');
    if (rawName === name) {
      try {
        return decodeURIComponent(rawValue.join('='));
      } catch {
        return null;
      }
    }
  }

  return null;
}

export async function bootstrap(
  options: { readonly port?: number; readonly host?: string } = {},
): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(ConfigService);
  const logger = new Logger('HTTP');

  // Nest's data source is connected and its migrations have completed at this point.
  if (config.getOrThrow<string>('NODE_ENV') === 'development') {
    try {
      const result = await seedDemoFleet(app.get(DataSource));
      new Logger('DatabaseSeed').log(
        `Demo fleet: ${result.branchesCreated} branches and ${result.vehiclesCreated} vehicles created; completed seeds are skipped.`,
      );
    } catch (error: unknown) {
      await app.close();
      throw error;
    }
  }

  // OAuth and MCP are registered directly on Express before Nest initialization.
  // Install parsers first so their JSON and URL-encoded request bodies are available.
  app.useBodyParser('json');
  app.useBodyParser('urlencoded', { extended: true });

  app.use((request: Request, response: Response, next: NextFunction) => {
    const incomingRequestId = request.header('x-request-id');
    const requestId =
      incomingRequestId !== undefined && incomingRequestId.length <= 100
        ? incomingRequestId
        : randomUUID();
    const startedAt = Date.now();

    request.requestId = requestId;
    response.setHeader('x-request-id', requestId);
    response.setHeader('x-content-type-options', 'nosniff');
    response.setHeader('x-frame-options', 'DENY');
    response.setHeader('referrer-policy', 'no-referrer');
    response.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=()');
    response.setHeader('cross-origin-opener-policy', 'same-origin');
    // Covers private data, authentication failures, OAuth redirects and MCP streams.
    // Public REST responses also stay out of intermediary caches by default.
    response.setHeader('cache-control', 'no-store');

    response.on('finish', () => {
      logger.log(
        JSON.stringify({
          requestId,
          method: request.method,
          path: request.path,
          statusCode: response.statusCode,
          durationMs: Date.now() - startedAt,
        }),
      );
    });

    next();
  });

  const allowedOrigins = parseAllowedOrigins(config.getOrThrow<string>('CORS_ORIGIN'));
  const publicMcpOrigin = config.get<string>('MCP_PUBLIC_URL');
  // Only the configured OAuth issuer's own origin may submit the consent form.
  // It must match the resource origin (checked by environment validation).
  const protectedOrigins = new Set(allowedOrigins);
  if (publicMcpOrigin !== undefined) protectedOrigins.add(new URL(publicMcpOrigin).origin);
  app.use(createOriginProtectionMiddleware(protectedOrigins));
  app.use(createRateLimitMiddleware(RATE_LIMIT_RULES, app.get(PostgresRateLimiter)));
  app.enableCors({
    origin: [...allowedOrigins],
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      // Preserves the offending property paths so clients can mark form fields.
      exceptionFactory: (errors: ValidationError[]) => new ValidationProblemException(errors),
    }),
  );
  app.useGlobalFilters(new ProblemDetailsFilter());

  const expressApp = app.getHttpAdapter().getInstance();
  const proxyAddresses = config.get<string>('TRUST_PROXY_ADDRESSES');
  if (proxyAddresses !== undefined) {
    expressApp.set(
      'trust proxy',
      proxyAddresses.split(',').map((value) => value.trim()),
    );
  } else if (config.getOrThrow<boolean>('TRUST_PROXY')) {
    expressApp.set('trust proxy', 1);
  }
  if (config.getOrThrow<boolean>('AUTH_COOKIE_SECURE')) {
    app.use((_request: Request, response: Response, next: NextFunction) => {
      response.setHeader('strict-transport-security', 'max-age=31536000; includeSubDomains');
      next();
    });
  }

  const mcpService = app.get(McpService);
  const authService = app.get(AuthService);
  const authContext = app.get(RequestAuthContextService);
  const oauth = app.get(OAuthService);

  expressApp.disable('x-powered-by');

  const publicMcpUrl = config.get<string>('MCP_PUBLIC_URL');
  const oauthIssuer = config.get<string>('MCP_OAUTH_ISSUER');

  if (publicMcpUrl !== undefined && oauthIssuer !== undefined) {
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
      scopes_supported: ['mcp:read', 'mcp:write', 'offline_access'],
    };
    const resourceMetadata = {
      resource,
      authorization_servers: [issuer],
      bearer_methods_supported: ['header'],
      scopes_supported: ['mcp:read', 'mcp:write'],
    };
    expressApp.get(
      ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'],
      (_request: Request, response: Response) => response.json(resourceMetadata),
    );
    expressApp.get(
      '/.well-known/oauth-authorization-server',
      (_request: Request, response: Response) => response.json(authorizationMetadata),
    );

    const handleOAuthError = (error: unknown, response: Response): void => {
      if (error instanceof OAuthError) {
        response.status(error.status).json({ error: error.code });
      } else if (error instanceof UnauthorizedException) {
        response.status(401).json({ error: 'invalid_credentials' });
      } else {
        logger.error('OAuth flow failed', error instanceof Error ? error.stack : undefined);
        response.status(500).json({ error: 'server_error' });
      }
    };
    const escapeHtml = (value: string): string =>
      value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

    const findSessionUser = async (request: Request): Promise<AuthenticatedUser | null> => {
      const token = readCookie(request.headers.cookie, AUTH_COOKIE_NAME);
      if (token === null) return null;
      try {
        return await authService.authenticate(token);
      } catch {
        return null;
      }
    };
    const renderConsentOptions = (ticket: string, account: AuthenticatedUser | null): string => {
      const hiddenTicket = '<input type="hidden" name="ticket" value="' + escapeHtml(ticket) + '">';
      const existingAccount =
        account === null
          ? ''
          : '<p>Aktuálně přihlášený účet: <strong>' +
            escapeHtml(account.email) +
            '</strong></p>' +
            '<form method="post" action="/oauth/consent">' +
            hiddenTicket +
            '<button type="submit" name="approved" value="yes">Povolit tomuto účtu</button></form>';
      const loginForm =
        '<form method="post" action="/oauth/consent">' +
        hiddenTicket +
        '<h2>' +
        (account === null ? 'Přihlášení' : 'Použít jiný účet') +
        '</h2>' +
        '<label>E-mail Hurtz <input type="email" name="email" required autocomplete="username"></label>' +
        '<label>Heslo Hurtz <input type="password" name="password" required autocomplete="current-password"></label>' +
        '<button type="submit" name="approved" value="yes">Povolit zadanému účtu</button></form>';
      const denyForm =
        '<form method="post" action="/oauth/consent">' +
        hiddenTicket +
        '<button type="submit" name="approved" value="no">Zamítnout</button></form>';
      return existingAccount + loginForm + denyForm;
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
        response.setHeader('cache-control', 'no-store');
        response.setHeader(
          'content-security-policy',
          "default-src 'none'; form-action 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
        );
        response.type('html')
          .send(`<!doctype html><html lang="cs"><head><meta charset="utf-8"><title>Hurtz MCP – souhlas</title></head>
<body><main><h1>Propojit Hurtz s externím asistentem?</h1>
<p>Aplikace <strong>${escapeHtml(details.clientName)}</strong> žádá o přístup v rozsahu: ${escapeHtml(details.scope)}.</p>
<p>Povolením přístupu umožníte asistentovi pracovat s vaším účtem podle udělených oprávnění.
Zápisové operace může provádět jen s oprávněním mcp:write.</p>
<p>Nemáte účet? <a href="/oauth/register?ticket=${encodeURIComponent(details.ticket)}">Vytvořit účet Hurtz</a></p>
${renderConsentOptions(details.ticket, await findSessionUser(request))}</main></body></html>`);
      } catch (error: unknown) {
        handleOAuthError(error, response);
      }
    });
    expressApp.get('/oauth/register', async (request: Request, response: Response) => {
      try {
        const ticket = request.query.ticket;
        if (typeof ticket !== 'string') throw new OAuthError('invalid_request');
        const authorization = await oauth.getPendingAuthorization(ticket);
        response.setHeader('cache-control', 'no-store');
        response.setHeader(
          'content-security-policy',
          "default-src 'none'; form-action 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
        );
        response.type('html')
          .send(`<!doctype html><html lang="cs"><head><meta charset="utf-8"><title>Hurtz – registrace</title></head>
<body><main><h1>Vytvořit účet Hurtz</h1>
<p>Registrace umožní pokračovat v propojení s <strong>${escapeHtml(authorization.clientName)}</strong>
(${escapeHtml(authorization.scope)}). Registrace sama o sobě přístup neuděluje.</p>
<form method="post" action="/oauth/register-account">
<input type="hidden" name="ticket" value="${escapeHtml(ticket)}">
<label>Jméno <input type="text" name="fullName" required minlength="2" maxlength="120"></label>
<label>E-mail <input type="email" name="email" required maxlength="254" autocomplete="email"></label>
<label>Heslo <input type="password" name="password" required minlength="10" maxlength="128" autocomplete="new-password"></label>
<button type="submit">Založit účet a pokračovat</button>
</form></main></body></html>`);
      } catch (error: unknown) {
        handleOAuthError(error, response);
      }
    });

    expressApp.post('/oauth/register-account', async (request: Request, response: Response) => {
      try {
        const registrationSchema = z.object({
          ticket: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
          fullName: z.string().trim().min(2).max(120),
          email: z.email().max(254),
          password: z.string().min(10).max(128),
        });
        const input = registrationSchema.safeParse(request.body);
        if (!input.success) throw new OAuthError('invalid_request');
        const login = await oauth.registerCustomer(input.data.ticket, {
          fullName: input.data.fullName,
          email: input.data.email,
          password: input.data.password,
        });
        response.cookie(AUTH_COOKIE_NAME, login.sessionToken, {
          httpOnly: true,
          secure: config.getOrThrow<boolean>('AUTH_COOKIE_SECURE'),
          sameSite: 'strict',
          path: '/',
          expires: login.expiresAt,
        });
        response.setHeader('cache-control', 'no-store');
        response.redirect(303, '/oauth/continue?ticket=' + encodeURIComponent(input.data.ticket));
      } catch (error: unknown) {
        if (error instanceof ConflictException) {
          response
            .status(409)
            .type('text/plain')
            .send('Tento e-mail už existuje. Vraťte se a použijte přihlášení.');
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
        const session = readCookie(request.headers.cookie, AUTH_COOKIE_NAME);
        if (session === null) throw new UnauthorizedException('Authentication required');
        const user = await authService.authenticate(session);
        response.setHeader('cache-control', 'no-store');
        response.setHeader(
          'content-security-policy',
          "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
        );
        response.type('html')
          .send(`<!doctype html><html lang="cs"><head><meta charset="utf-8"><title>Hurtz – souhlas</title></head>
<body><main><h1>Propojit Hurtz?</h1>
<p>Klient: <strong>${escapeHtml(authorization.clientName)}</strong></p>
<p>Oprávnění: <strong>${escapeHtml(authorization.scope)}</strong></p>
${renderConsentOptions(ticket, user)}</main></body></html>`);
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
          const session = readCookie(request.headers.cookie, AUTH_COOKIE_NAME);
          if (session === null) throw new UnauthorizedException('Authentication required');
          const user = await authService.authenticate(session);
          redirect = await oauth.approveAuthenticated(form.ticket, user);
        }
        response.redirect(303, redirect);
      } catch (error: unknown) {
        handleOAuthError(error, response);
      }
    });
    expressApp.post('/oauth/token', async (request: Request, response: Response) => {
      try {
        const result = await oauth.token(request.body);
        response.setHeader('cache-control', 'no-store');
        response.setHeader('pragma', 'no-cache');
        response.json(result);
      } catch (error: unknown) {
        handleOAuthError(error, response);
      }
    });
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

  expressApp.all('/mcp', async (request: Request, response: Response) => {
    let user: AuthenticatedUser;
    let scopes: ReadonlySet<string> = new Set(['mcp:read', 'mcp:write']);
    try {
      const bearer = request.header('authorization');
      if (publicMcpUrl !== undefined && oauthIssuer !== undefined && bearer !== undefined) {
        const authorized = await oauth.authenticate(bearer);
        user = authorized.user;
        scopes = authorized.scope;
      } else {
        // Production remote MCP clients must use OAuth bearer tokens. Session
        // cookie authentication is only a local development/testing convenience.
        if (config.getOrThrow<string>('NODE_ENV') === 'production') {
          throw new Error('OAuth bearer token required');
        }
        const sessionToken = readCookie(request.headers.cookie, AUTH_COOKIE_NAME);
        if (sessionToken === null || sessionToken === '') throw new Error('Missing credential');
        user = await authService.authenticate(sessionToken);
      }
    } catch {
      if (publicMcpUrl !== undefined && oauthIssuer !== undefined) {
        const origin = new URL(publicMcpUrl).origin;
        response.setHeader(
          'WWW-Authenticate',
          `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`,
        );
      }
      sendProblem(response, request, 401, 'Authentication is required');
      return;
    }

    try {
      // Express has already consumed the JSON stream. Await protocol errors rather
      // than losing rejected promises or reporting handler failures as HTTP 401.
      const parsedBody: unknown = request.body;
      await authContext.run(
        user,
        () => mcpService.nodeHandler(request, response, parsedBody),
        scopes,
      );
    } catch (error: unknown) {
      logger.error('MCP request failed', error instanceof Error ? error.stack : undefined);
      if (!response.headersSent) {
        sendProblem(response, request, 500, 'MCP request failed');
      } else if (!response.writableEnded) {
        response.end();
      }
    }
  });

  app.setGlobalPrefix('api');

  if (config.getOrThrow<string>('NODE_ENV') !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Hurtz API')
      .setDescription('Car rental and fleet management API')
      .setVersion('0.1.0')
      .addCookieAuth(
        AUTH_COOKIE_NAME,
        {
          type: 'apiKey',
          in: 'cookie',
          description: 'Authenticated Hurtz session cookie',
        },
        'hurtz-session',
      )
      .build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, swaggerConfig));
  }

  app.enableShutdownHooks();
  await app.listen(options.port ?? config.getOrThrow<number>('PORT'), options.host ?? '0.0.0.0');
  return app;
}

if (require.main === module) {
  void bootstrap();
}
