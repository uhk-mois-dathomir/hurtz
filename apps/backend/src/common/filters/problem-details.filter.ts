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
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return 'Neplatné údaje';
      case HttpStatus.UNAUTHORIZED:
        return 'Vyžadováno přihlášení';
      case HttpStatus.FORBIDDEN:
        return 'Nedostatečné oprávnění';
      case HttpStatus.NOT_FOUND:
        return 'Nenalezeno';
      case HttpStatus.CONFLICT:
        return 'Požadavek nelze provést';
      case HttpStatus.TOO_MANY_REQUESTS:
        return 'Příliš mnoho požadavků';
      default:
        return status >= HttpStatus.INTERNAL_SERVER_ERROR ? 'Chyba serveru' : 'Požadavek se nezdařil';
    }
  }

  private getDetail(exception: unknown): string {
    if (!(exception instanceof HttpException)) {
      return 'Došlo k neočekávané chybě serveru. Zkuste akci zopakovat.';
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
