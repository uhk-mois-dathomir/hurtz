import { type INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule } from '@nestjs/swagger';
import type { ValidationError } from 'class-validator';
import { DataSource } from 'typeorm';

import { AppModule } from './app.module';
import { ProblemDetailsFilter } from './common/filters/problem-details.filter';
import { createRequestContextMiddleware } from './common/http/request-context.middleware';
import { NestRateLimiter } from './common/security/nestjs-rate-limiter';
import {
  createOriginProtectionMiddleware,
  parseAllowedOrigins,
} from './common/security/origin-policy';
import { createRateLimitMiddleware, PUBLIC_RATE_LIMIT_RULES } from './common/security/rate-limit';
import { createSecurityHeadersMiddleware } from './common/security/security-headers';
import { ValidationProblemException } from './common/validation/validation-problem';
import { seedDemoFleet } from './database/seeds/seed-demo-fleet';
import { AuthService } from './modules/auth/services/auth.service';
import { RequestAuthContextService } from './modules/auth/services/request-auth-context.service';
import { registerMcpRoutes } from './modules/mcp/mcp-http.routes';
import { McpService } from './modules/mcp/services/mcp.service';
import { registerOAuthRoutes } from './modules/oauth/oauth-http.routes';
import { OAuthService } from './modules/oauth/services/oauth.service';
import { API_PREFIX, buildSwaggerDocument } from './openapi/swagger-document';

export async function bootstrap(
  options: { readonly port?: number; readonly host?: string } = {},
): Promise<INestApplication> {
  // The untouched request body is kept so payment webhook signatures can be verified.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  const config = app.get(ConfigService);
  const logger = new Logger('HTTP');
  const nodeEnv = config.getOrThrow<string>('NODE_ENV');
  const authCookieSecure = config.getOrThrow<boolean>('AUTH_COOKIE_SECURE');

  // Nest's data source is connected and its migrations have completed at this point.
  if (nodeEnv === 'development') {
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
  app.use(createSecurityHeadersMiddleware(authCookieSecure));
  app.useBodyParser('json');
  app.useBodyParser('urlencoded', { extended: true });
  app.use(createRequestContextMiddleware(logger));

  const allowedOrigins = parseAllowedOrigins(config.getOrThrow<string>('CORS_ORIGIN'));
  const publicMcpUrl = config.get<string>('MCP_PUBLIC_URL');
  const oauthIssuer = config.get<string>('MCP_OAUTH_ISSUER');
  // Only the configured OAuth issuer's own origin may submit the consent form.
  // It must match the resource origin (checked by environment validation).
  const protectedOrigins = new Set(allowedOrigins);
  if (publicMcpUrl !== undefined) protectedOrigins.add(new URL(publicMcpUrl).origin);
  app.use(createOriginProtectionMiddleware(protectedOrigins));
  // Direct Express OAuth/MCP endpoints are not routed through Nest guards.
  app.use(
    createRateLimitMiddleware(
      PUBLIC_RATE_LIMIT_RULES.filter((rule) => !rule.path.startsWith('/api/')),
      app.get(NestRateLimiter),
    ),
  );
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

  const mcpService = app.get(McpService);
  const authService = app.get(AuthService);
  const authContext = app.get(RequestAuthContextService);
  const oauth = app.get(OAuthService);

  if (publicMcpUrl !== undefined && oauthIssuer !== undefined) {
    registerOAuthRoutes(expressApp, {
      publicMcpUrl,
      oauthIssuer,
      authCookieSecure,
      oauth,
      authService,
      logger,
    });
  }

  registerMcpRoutes(expressApp, {
    publicMcpUrl,
    oauthIssuer,
    isProduction: nodeEnv === 'production',
    oauth,
    authService,
    authContext,
    mcpService,
    logger,
  });

  app.setGlobalPrefix(API_PREFIX);

  if (nodeEnv !== 'production') {
    SwaggerModule.setup('api/docs', app, buildSwaggerDocument(app));
  }

  app.enableShutdownHooks();
  await app.listen(options.port ?? config.getOrThrow<number>('PORT'), options.host ?? '0.0.0.0');
  return app;
}

if (require.main === module) {
  void bootstrap();
}
