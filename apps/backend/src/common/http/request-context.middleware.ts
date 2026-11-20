import { randomUUID } from 'node:crypto';
import type { Logger } from '@nestjs/common';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

export function createRequestContextMiddleware(logger: Logger): RequestHandler {
  return (request: Request, response: Response, next: NextFunction) => {
    const incomingRequestId = request.header('x-request-id');
    const requestId =
      incomingRequestId !== undefined && incomingRequestId.length <= 100
        ? incomingRequestId
        : randomUUID();
    const startedAt = Date.now();

    request.requestId = requestId;
    response.setHeader('x-request-id', requestId);
    response.setHeader('permissions-policy', 'camera=(), microphone=(), geolocation=()');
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
  };
}
