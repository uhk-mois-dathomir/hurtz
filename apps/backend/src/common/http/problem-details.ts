import { HttpStatus } from '@nestjs/common';
import type { Request, Response } from 'express';

export interface ProblemDetails {
  readonly type: string;
  readonly title: string;
  readonly status: number;
  readonly detail: string;
  readonly code: string;
  readonly params?: Readonly<Record<string, string | number | boolean>>;
  readonly instance: string;
  readonly requestId?: string;
  /** Present for request validation failures, keyed by property path. */
  readonly errors?: Readonly<Record<string, readonly string[]>>;
}

const STATUS_TITLES: Readonly<Record<number, string>> = {
  [HttpStatus.BAD_REQUEST]: 'Bad Request',
  [HttpStatus.UNAUTHORIZED]: 'Unauthorized',
  [HttpStatus.FORBIDDEN]: 'Forbidden',
  [HttpStatus.NOT_FOUND]: 'Not Found',
  [HttpStatus.CONFLICT]: 'Conflict',
  [HttpStatus.TOO_MANY_REQUESTS]: 'Too Many Requests',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'Service Unavailable',
};

const DEFAULT_STATUS_CODES: Readonly<Record<number, string>> = {
  [HttpStatus.BAD_REQUEST]: 'BAD_REQUEST',
  [HttpStatus.UNAUTHORIZED]: 'AUTH_REQUIRED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.CONFLICT]: 'CONFLICT',
  [HttpStatus.TOO_MANY_REQUESTS]: 'RATE_LIMITED',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
};

export function getProblemTitle(status: number): string {
  return (
    STATUS_TITLES[status] ??
    (status >= Number(HttpStatus.INTERNAL_SERVER_ERROR)
      ? 'Internal Server Error'
      : 'Request Failed')
  );
}

export function getDefaultProblemCode(status: number): string {
  return (
    DEFAULT_STATUS_CODES[status] ??
    (status >= Number(HttpStatus.INTERNAL_SERVER_ERROR) ? 'INTERNAL_ERROR' : 'HTTP_ERROR')
  );
}

export interface SendProblemOptions {
  readonly code?: string;
  readonly title?: string;
  readonly params?: Readonly<Record<string, string | number | boolean>>;
  readonly errors?: Readonly<Record<string, readonly string[]>>;
}

/** Send an RFC 9457 application/problem+json response with standard request metadata. */
export function sendProblem(
  response: Response,
  request: Pick<Request, 'originalUrl' | 'requestId'>,
  status: number,
  detail: string,
  options?: SendProblemOptions,
): void {
  const body: ProblemDetails = {
    type: 'about:blank',
    title: options?.title ?? getProblemTitle(status),
    status,
    detail,
    code: options?.code ?? getDefaultProblemCode(status),
    ...(options?.params !== undefined ? { params: options.params } : {}),
    instance: request.originalUrl,
    requestId: request.requestId,
    ...(options?.errors !== undefined ? { errors: options.errors } : {}),
  };
  response.status(status).type('application/problem+json').json(body);
}
