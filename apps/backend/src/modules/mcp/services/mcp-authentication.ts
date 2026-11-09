import {
  getOAuthProtectedResourceMetadataUrl,
  requireBearerAuth,
} from '@modelcontextprotocol/express';
import { OAuthError, OAuthErrorCode } from '@modelcontextprotocol/server';
import { UnauthorizedException } from '@nestjs/common';
import type { RequestHandler } from 'express';

import type { RequestAuthContextService } from '../../auth/services/request-auth-context.service';
import type { OAuthBearer, OAuthService } from '../../oauth/services/oauth.service';

export function createMcpBearerMiddleware(
  oauth: Pick<OAuthService, 'authenticate'>,
  authContext: RequestAuthContextService,
  resource: URL,
): RequestHandler {
  return (request, response, next) => {
    // Keep the typed user identity local to this request, including concurrent calls.
    let authorized: OAuthBearer | undefined;
    const authenticate = requireBearerAuth({
      resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(resource),
      expectedResource: resource,
      verifier: {
        verifyAccessToken: async (token) => {
          try {
            authorized = await oauth.authenticate('Bearer ' + token);
          } catch (error: unknown) {
            if (error instanceof UnauthorizedException) {
              throw new OAuthError(OAuthErrorCode.InvalidToken, 'Invalid access token');
            }
            throw error;
          }
          return {
            token,
            clientId: authorized.clientId,
            expiresAt: authorized.expiresAt,
            resource: new URL(authorized.resource),
            scopes: [...authorized.scope],
          };
        },
      },
    });
    return authenticate(request, response, (error?: unknown) => {
      if (error !== undefined) return next(error);
      if (authorized === undefined) return next(new Error('Missing verified MCP identity'));
      authContext.run(authorized.user, next, authorized.scope);
    });
  };
}
