import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { Express, Request, Response } from 'express';

import { AppModule } from './app.module';
import { ProblemDetailsFilter } from './common/filters/problem-details.filter';
import { AUTH_COOKIE_NAME } from './modules/auth/guards/auth.guard';
import { AuthService } from './modules/auth/services/auth.service';
import { RequestAuthContextService } from './modules/auth/services/request-auth-context.service';
import { McpService } from './mcp/services/mcp.service';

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

  app.enableCors({
    origin: config.getOrThrow<string>('CORS_ORIGIN').split(',').map((origin) => origin.trim()),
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
  const mcpService = app.get(McpService);
  const authService = app.get(AuthService);
  const authContext = app.get(RequestAuthContextService);

  expressApp.all('/mcp', async (request: Request, response: Response) => {
    const sessionToken = readCookie(request.headers.cookie, AUTH_COOKIE_NAME);
    if (sessionToken === null || sessionToken === '') {
      response.status(401).type('application/problem+json').json({
        type: 'about:blank',
        title: 'Request failed',
        status: 401,
        detail: 'Authentication is required',
        instance: request.originalUrl,
      });
      return;
    }

    try {
      const user = await authService.authenticate(sessionToken);
      authContext.run(user, () => {
        // Nest/Express has already parsed JSON, so pass the body to MCP instead of re-reading the consumed stream.
        const parsedBody: unknown = request.body;
        void mcpService.nodeHandler(request, response, parsedBody);
      });
    } catch {
      response.status(401).type('application/problem+json').json({
        type: 'about:blank',
        title: 'Request failed',
        status: 401,
        detail: 'Authentication is required',
        instance: request.originalUrl,
      });
    }
  });

  app.setGlobalPrefix('api');

  const swaggerConfig = new DocumentBuilder()
    .setTitle('Hurtz API')
    .setDescription('Car rental and fleet management API')
    .setVersion('0.1.0')
    .build();
  SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, swaggerConfig));

  await app.listen(config.getOrThrow<number>('PORT'));
}

void bootstrap();
