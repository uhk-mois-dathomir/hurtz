import type { Logger } from '@nestjs/common';
import type { Express, NextFunction, Request, Response } from 'express';

import { readSessionCookie } from '../auth/security/session-cookie';
import type { AuthService } from '../auth/services/auth.service';
import type { RequestAuthContextService } from '../auth/services/request-auth-context.service';
import type { OAuthService } from '../oauth/services/oauth.service';
import { createMcpBearerMiddleware } from './services/mcp-authentication';
import type { McpService } from './services/mcp.service';

function sendProblem(
  response: Response,
  request: Request,
  status: number,
  detail: string,
  code: string,
): void {
  response.status(status).type('application/problem+json').json({
    type: 'about:blank',
    title: 'Request failed',
    status,
    detail,
    code,
    instance: request.originalUrl,
    requestId: request.requestId,
  });
}

export interface McpRoutesOptions {
  readonly publicMcpUrl?: string;
  readonly oauthIssuer?: string;
  readonly isProduction: boolean;
  readonly oauth: OAuthService;
  readonly authService: AuthService;
  readonly authContext: RequestAuthContextService;
  readonly mcpService: McpService;
  readonly logger: Logger;
}

export function registerMcpRoutes(expressApp: Express, options: McpRoutesOptions): void {
  const {
    publicMcpUrl,
    oauthIssuer,
    isProduction,
    oauth,
    authService,
    authContext,
    mcpService,
    logger,
  } = options;
  const bearerMiddleware =
    publicMcpUrl !== undefined && oauthIssuer !== undefined
      ? createMcpBearerMiddleware(oauth, authContext, new URL(publicMcpUrl))
      : undefined;

  expressApp.all('/mcp', (request: Request, response: Response, next: NextFunction) => {
    const sessionToken = readSessionCookie(request.headers.cookie);
    if (
      bearerMiddleware !== undefined &&
      (request.header('authorization') !== undefined || isProduction || !sessionToken)
    ) {
      return bearerMiddleware(request, response, next);
    }
    // Cookie authentication remains a local development/testing convenience.
    if (isProduction || !sessionToken) {
      sendProblem(response, request, 401, 'Authentication is required', 'AUTH_REQUIRED');
      return;
    }
    return authService.authenticate(sessionToken).then(
      (user) => authContext.run(user, next),
      () => {
        if (bearerMiddleware !== undefined) return bearerMiddleware(request, response, next);
        sendProblem(response, request, 401, 'Authentication is required', 'AUTH_REQUIRED');
      },
    );
  });

  expressApp.all('/mcp', async (request: Request, response: Response) => {
    try {
      // Express has already consumed the JSON stream. Await protocol errors rather
      // than losing rejected promises or reporting handler failures as HTTP 401.
      const parsedBody: unknown = request.body;
      await mcpService.nodeHandler(request, response, parsedBody);
    } catch (error: unknown) {
      logger.error('MCP request failed', error instanceof Error ? error.stack : undefined);
      if (!response.headersSent) {
        sendProblem(response, request, 500, 'MCP request failed', 'MCP_REQUEST_FAILED');
      } else if (!response.writableEnded) {
        response.end();
      }
    }
  });
}
