import type { NextFunction, Request, Response } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface OriginRequest {
  readonly method: string;
  readonly path: string;
  readonly origin?: string;
  readonly referer?: string;
  readonly fetchSite?: string;
  readonly hasCookies?: boolean;
}

// Only exact HTTP(S) origins are allowed; paths, wildcards and opaque origins fail closed.
export function parseAllowedOrigins(value: string): ReadonlySet<string> {
  const origins = value.split(',').map((origin) => origin.trim());
  if (origins.some((origin) => !isValidOrigin(origin))) {
    throw new Error('CORS_ORIGIN must contain comma-separated HTTP(S) origins without paths');
  }
  return new Set(origins);
}

function isValidOrigin(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'https:' || url.protocol === 'http:') &&
      url.origin === value &&
      url.username === '' &&
      url.password === '' &&
      url.search === '' &&
      url.hash === ''
    );
  } catch {
    return false;
  }
}

function refererOrigin(referer: string): string | null {
  try {
    const url = new URL(referer);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}

export function isAllowedRequestOrigin(
  request: OriginRequest,
  allowedOrigins: ReadonlySet<string>,
): boolean {
  const isMcp = request.path === '/mcp' || request.path.startsWith('/mcp/');
  if (!isMcp && SAFE_METHODS.has(request.method)) return true;

  if (request.origin !== undefined) {
    return allowedOrigins.has(request.origin) && isValidOrigin(request.origin);
  }

  if (request.referer !== undefined) {
    const sourceOrigin = refererOrigin(request.referer);
    return sourceOrigin !== null && allowedOrigins.has(sourceOrigin);
  }

  // External MCP clients need not send Origin. Browsers with Origin or
  // Fetch Metadata are never given an origin-less cookie-auth bypass.
  if (request.fetchSite !== undefined) return false;
  if (isMcp) return true;

  // Only origin-less, cookie-less non-browser REST clients are accepted.
  return request.hasCookies !== true;
}

export function createOriginProtectionMiddleware(
  allowedOrigins: ReadonlySet<string>,
): (request: Request, response: Response, next: NextFunction) => void {
  return (request, response, next) => {
    const allowed = isAllowedRequestOrigin(
      {
        method: request.method,
        path: request.path,
        origin: request.header('origin') ?? undefined,
        referer: request.header('referer') ?? undefined,
        fetchSite: request.header('sec-fetch-site') ?? undefined,
        hasCookies: request.headers.cookie !== undefined && request.headers.cookie !== '',
      },
      allowedOrigins,
    );

    if (!allowed) {
      response.status(403).type('application/problem+json').json({
        type: 'about:blank',
        title: 'Request failed',
        status: 403,
        detail: 'Request origin is not allowed',
        instance: request.originalUrl,
        requestId: request.requestId,
      });
      return;
    }
    next();
  };
}
