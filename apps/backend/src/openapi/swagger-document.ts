import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { OpenAPIObject } from '@nestjs/swagger';

import { AUTH_COOKIE_NAME } from '../modules/auth/security/session-cookie';

export const API_PREFIX = 'api';
export const SWAGGER_SESSION_SECURITY_SCHEME = 'hurtz-session';

/**
 * Single source of the published contract: served at `/api/docs` and exported
 * for client generation, so a generated client can never describe a different API.
 */
export function buildSwaggerDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Hurtz API')
    .setDescription('Car rental and fleet management API')
    .setVersion('0.1.0')
    .addServer('/' + API_PREFIX)
    .addCookieAuth(
      AUTH_COOKIE_NAME,
      {
        type: 'apiKey',
        in: 'cookie',
        description: 'Authenticated Hurtz session cookie',
      },
      SWAGGER_SESSION_SECURITY_SCHEME,
    )
    .build();

  return SwaggerModule.createDocument(app, config, { ignoreGlobalPrefix: true });
}
