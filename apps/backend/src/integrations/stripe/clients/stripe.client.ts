import {
  BadGatewayException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';

const HTTP_NOT_FOUND = 404;

const stripeErrorSchema = z.object({
  error: z.object({ type: z.string().optional(), code: z.string().optional() }),
});

export type StripeFormParams = Readonly<Record<string, string>>;

/** Low-level Stripe REST transport: authentication, timeouts, idempotency and error mapping. */
@Injectable()
export class StripeClient {
  private readonly logger = new Logger(StripeClient.name);

  constructor(private readonly config: ConfigService) {}

  get(path: string): Promise<unknown> {
    return this.request('GET', path);
  }

  /** The idempotency key lets a retried request return the original Stripe object. */
  post(path: string, params: StripeFormParams, idempotencyKey: string): Promise<unknown> {
    return this.request('POST', path, params, idempotencyKey);
  }

  private async request(
    method: 'GET' | 'POST',
    path: string,
    params?: StripeFormParams,
    idempotencyKey?: string,
  ): Promise<unknown> {
    const response = await this.send(method, path, params, idempotencyKey);
    if (response.ok) return this.readJson(response);

    const failure = stripeErrorSchema.safeParse(await this.readJson(response).catch(() => null));
    // Stripe's message may echo request details, so only the machine-readable part is logged.
    this.logger.warn(
      `Stripe ${method} ${path.split('/').slice(0, 3).join('/')} failed with ${response.status}` +
        (failure.success ? ` (${failure.data.error.code ?? failure.data.error.type})` : ''),
    );
    if (response.status === HTTP_NOT_FOUND) {
      throw new NotFoundException({
        message: 'The payment gateway does not know this payment.',
        code: 'PAYMENT_GATEWAY_NOT_FOUND',
      });
    }
    throw new BadGatewayException({
      message: 'The payment gateway rejected the request.',
      code: 'PAYMENT_GATEWAY_ERROR',
    });
  }

  private async send(
    method: 'GET' | 'POST',
    path: string,
    params?: StripeFormParams,
    idempotencyKey?: string,
  ): Promise<Response> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      Authorization: `Bearer ${this.config.getOrThrow<string>('STRIPE_SECRET_KEY')}`,
    };
    if (idempotencyKey !== undefined) headers['Idempotency-Key'] = idempotencyKey;
    try {
      return await fetch(new URL(path, this.config.getOrThrow<string>('STRIPE_API_BASE_URL')), {
        method,
        headers,
        body: params === undefined ? undefined : new URLSearchParams(params),
        signal: AbortSignal.timeout(this.config.getOrThrow<number>('STRIPE_TIMEOUT_MS')),
      });
    } catch {
      throw new ServiceUnavailableException({
        message: 'The payment gateway is currently unavailable.',
        code: 'PAYMENT_GATEWAY_UNAVAILABLE',
      });
    }
  }

  private async readJson(response: Response): Promise<unknown> {
    try {
      return await response.json();
    } catch {
      throw new BadGatewayException({
        message: 'The payment gateway returned an unreadable response.',
        code: 'PAYMENT_GATEWAY_INVALID_RESPONSE',
      });
    }
  }
}
