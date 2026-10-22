import { WriteRateLimitException } from '../security/user-write-rate-limiter';
import {
  ArgumentsHost,
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Request, Response } from 'express';

import { ValidationProblemException } from '../validation/validation-problem';

interface ProblemDetails {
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

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();

    const internalServerError: number = HttpStatus.INTERNAL_SERVER_ERROR;
    const status =
      exception instanceof HttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const detail = this.getDetail(exception);
    const title = this.getTitle(status);

    const body: ProblemDetails = {
      type: 'about:blank',
      title,
      status,
      detail,
      code: this.getCode(exception, status),
      ...(this.getParameters(exception) !== undefined
        ? { params: this.getParameters(exception) }
        : {}),
      instance: request.originalUrl,
      requestId: request.requestId,
      ...(exception instanceof ValidationProblemException ? { errors: exception.fieldErrors } : {}),
    };

    // This filter replaces Nest's default handler, which would otherwise log the
    // stack trace. Unexpected failures must stay diagnosable from the logs alone.
    if (status >= internalServerError) {
      this.logger.error(
        JSON.stringify({
          requestId: request.requestId,
          method: request.method,
          path: request.path,
          status,
        }),
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    if (exception instanceof WriteRateLimitException) {
      response.setHeader('retry-after', exception.retryAfterSeconds);
    }
    response.status(status).type('application/problem+json').json(body);
  }

  private getTitle(status: number): string {
    const titles: Readonly<Record<number, string>> = {
      [HttpStatus.BAD_REQUEST]: 'Bad Request',
      [HttpStatus.UNAUTHORIZED]: 'Unauthorized',
      [HttpStatus.FORBIDDEN]: 'Forbidden',
      [HttpStatus.NOT_FOUND]: 'Not Found',
      [HttpStatus.CONFLICT]: 'Conflict',
      [HttpStatus.TOO_MANY_REQUESTS]: 'Too Many Requests',
    };
    return (
      titles[status] ??
      (status >= Number(HttpStatus.INTERNAL_SERVER_ERROR)
        ? 'Internal Server Error'
        : 'Request Failed')
    );
  }

  private getCode(exception: unknown, status: number): string {
    if (exception instanceof ValidationProblemException) return 'VALIDATION_FAILED';
    if (exception instanceof HttpException) {
      const body: unknown = exception.getResponse();
      if (
        typeof body === 'object' &&
        body !== null &&
        'code' in body &&
        typeof body.code === 'string' &&
        /^[A-Z][A-Z0-9_]*$/.test(body.code)
      )
        return body.code;
    }
    const codes: Readonly<Record<number, string>> = {
      [HttpStatus.BAD_REQUEST]: 'BAD_REQUEST',
      [HttpStatus.UNAUTHORIZED]: 'AUTH_REQUIRED',
      [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
      [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
      [HttpStatus.CONFLICT]: 'CONFLICT',
      [HttpStatus.TOO_MANY_REQUESTS]: 'RATE_LIMITED',
    };
    return (
      codes[status] ??
      (status >= Number(HttpStatus.INTERNAL_SERVER_ERROR) ? 'INTERNAL_ERROR' : 'HTTP_ERROR')
    );
  }

  private getParameters(
    exception: unknown,
  ): Readonly<Record<string, string | number | boolean>> | undefined {
    if (!(exception instanceof HttpException)) return undefined;
    const response: unknown = exception.getResponse();
    if (typeof response !== 'object' || response === null || !('params' in response))
      return undefined;
    const value: unknown = response.params;
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
    const params: Record<string, string | number | boolean> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (
        (typeof entry === 'string' && entry.length <= 256) ||
        (typeof entry === 'number' && Number.isFinite(entry)) ||
        typeof entry === 'boolean'
      )
        params[key] = entry;
    }
    return Object.keys(params).length ? params : undefined;
  }

  private getDetail(exception: unknown): string {
    if (!(exception instanceof HttpException)) {
      return 'An unexpected server error occurred. Try again later.';
    }

    const response = exception.getResponse();
    if (typeof response === 'string') {
      return response;
    }

    if (typeof response === 'object' && response !== null && 'message' in response) {
      const message: unknown = response.message;
      if (Array.isArray(message)) {
        return message.filter((item): item is string => typeof item === 'string').join('; ');
      }
      if (typeof message === 'string') {
        return message;
      }
    }
    return exception.message;
  }
}
