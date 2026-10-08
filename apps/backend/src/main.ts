import { randomUUID } from 'node:crypto';

import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Express, NextFunction, Request, Response } from 'express';

import { AppModule } from './app.module';
import { ProblemDetailsFilter } from './common/filters/problem-details.filter';
import { createOriginProtectionMiddleware, parseAllowedOrigins } from './common/security/origin-policy';
import { AUTH_COOKIE_NAME } from './modules/auth/guards/auth.guard';
import { AuthService } from './modules/auth/services/auth.service';
import type { AuthenticatedUser } from './modules/auth/types/authenticated-user';
import { RequestAuthContextService } from './modules/auth/services/request-auth-context.service';
import { McpService } from './mcp/services/mcp.service';

function sendProblem(
  response: Response,
  request: Request,
  status: number,
  detail: string,
): void {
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

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  const logger = new Logger('HTTP');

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
    response.setHeader(
      'permissions-policy',
      'camera=(), microphone=(), geolocation=()',
    );
    response.setHeader('cross-origin-opener-policy', 'same-origin');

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
  // CORS alone does not block cross-site form posts or direct MCP requests.
  app.use(createOriginProtectionMiddleware(allowedOrigins));
  app.enableCors({
    origin: [...allowedOrigins],
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new ProblemDetailsFilter());

  const expressApp = app.getHttpAdapter().getInstance() as Express;
  if (config.getOrThrow<boolean>('TRUST_PROXY')) {
    expressApp.set('trust proxy', 1);
  }
  if (config.getOrThrow<boolean>('AUTH_COOKIE_SECURE')) {
    app.use((_request: Request, response: Response, next: NextFunction) => {
      response.setHeader(
        'strict-transport-security',
        'max-age=31536000; includeSubDomains',
      );
      next();
    });
  }

  const mcpService = app.get(McpService);
  const authService = app.get(AuthService);
  const authContext = app.get(RequestAuthContextService);

  expressApp.disable('x-powered-by');

  // RFC 9728: tell remote MCP hosts where to obtain resource-bound OAuth tokens.
  const publicMcpUrl = config.get<string>('MCP_PUBLIC_URL');
  const oauthIssuer = config.get<string>('MCP_OAUTH_ISSUER');
  if (publicMcpUrl !== undefined && oauthIssuer !== undefined) {
    const resource = new URL(publicMcpUrl).toString();
    const origin = new URL(resource).origin;
    const resourceMetadata = {
      resource,
      authorization_servers: [oauthIssuer],
      bearer_methods_supported: ['header'],
    };
    expressApp.get('/.well-known/oauth-protected-resource', (_request: Request, response: Response) => {
      response.json(resourceMetadata);
    });
    expressApp.get('/.well-known/oauth-protected-resource/mcp', (_request: Request, response: Response) => {
      response.json(resourceMetadata);
    });
    expressApp.get('/.well-known/oauth-authorization-server', (_request: Request, response: Response) => {
      response.redirect(302, new URL('/.well-known/oauth-authorization-server', oauthIssuer).toString());
    });
  }

  expressApp.all('/mcp', async (request: Request, response: Response) => {
    const sessionToken = readCookie(request.headers.cookie, AUTH_COOKIE_NAME);
    if (sessionToken === null || sessionToken === '') {
      sendProblem(response, request, 401, 'Authentication is required');
      return;
    }

    let user: AuthenticatedUser;
    try {
      user = await authService.authenticate(sessionToken);
    } catch {
      sendProblem(response, request, 401, 'Authentication is required');
      return;
    }

    try {
      // Express has already consumed the JSON stream. Await protocol errors rather
      // than losing rejected promises or reporting handler failures as HTTP 401.
      const parsedBody: unknown = request.body;
      await authContext.run(user, () => mcpService.nodeHandler(request, response, parsedBody));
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
  await app.listen(config.getOrThrow<number>('PORT'));
}

void bootstrap();
