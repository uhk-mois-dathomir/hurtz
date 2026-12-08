import { BadGatewayException, BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';

import { StripeClient, type StripeFormParams } from '../clients/stripe.client';
import { isValidStripeSignature } from './stripe-webhook-signature';

/** Stripe accepts 30 minutes at the earliest; the extra minute absorbs clock skew. */
const CHECKOUT_SESSION_TTL_SECONDS = 31 * 60;

/** Identifiers of hosted Checkout Sessions created with a test-mode key. */
export const STRIPE_CHECKOUT_SESSION_ID_PATTERN = /^cs_test_[A-Za-z0-9]{1,200}$/;

/** Events that mean a hosted checkout has collected the money. */
const CHECKOUT_PAID_EVENT_TYPES: readonly string[] = [
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
];

const checkoutSessionSchema = z.object({
  id: z.string().regex(STRIPE_CHECKOUT_SESSION_ID_PATTERN),
  status: z.enum(['open', 'complete', 'expired']),
  payment_status: z.enum(['paid', 'unpaid', 'no_payment_required']),
  amount_total: z.number().int().nonnegative(),
  currency: z.string().length(3),
  payment_intent: z.string().min(1).nullable(),
  url: z.url().nullable(),
  metadata: z.record(z.string(), z.string()).nullable(),
});

const refundSchema = z.object({ id: z.string().min(1) });

const webhookEventSchema = z.object({
  type: z.string(),
  data: z.object({ object: z.object({ id: z.string() }) }),
});

export interface StripeCheckoutSession {
  readonly id: string;
  readonly status: 'open' | 'complete' | 'expired';
  readonly isPaid: boolean;
  /** Amount in the currency's minor unit (haléře for CZK). */
  readonly amountCents: number;
  /** Upper-case ISO 4217 code. */
  readonly currency: string;
  readonly paymentIntentId: string | null;
  /** Hosted payment page; present only while the session is open. */
  readonly url: string | null;
  readonly metadata: Readonly<Record<string, string>>;
}

export interface CreateCheckoutSessionInput {
  readonly amountCents: number;
  readonly currency: string;
  readonly productName: string;
  /** May contain the literal `{CHECKOUT_SESSION_ID}` placeholder Stripe substitutes. */
  readonly successUrl: string;
  readonly cancelUrl: string;
  readonly metadata: Readonly<Record<string, string>>;
  readonly idempotencyKey: string;
}

function invalidGatewayResponse(): BadGatewayException {
  return new BadGatewayException({
    message: 'The payment gateway returned invalid data.',
    code: 'PAYMENT_GATEWAY_INVALID_RESPONSE',
  });
}

/** Application-facing Stripe Checkout operations; every response is validated before use. */
@Injectable()
export class StripeCheckoutService {
  constructor(
    private readonly client: StripeClient,
    private readonly config: ConfigService,
  ) {}

  isEnabled(): boolean {
    return this.config.get<string>('STRIPE_SECRET_KEY') !== undefined;
  }

  isWebhookEnabled(): boolean {
    return this.config.get<string>('STRIPE_WEBHOOK_SECRET') !== undefined;
  }

  async createSession(input: CreateCheckoutSessionInput): Promise<StripeCheckoutSession> {
    const params: Record<string, string> = {
      mode: 'payment',
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      expires_at: String(Math.floor(Date.now() / 1000) + CHECKOUT_SESSION_TTL_SECONDS),
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': input.currency.toLowerCase(),
      'line_items[0][price_data][unit_amount]': String(input.amountCents),
      'line_items[0][price_data][product_data][name]': input.productName,
    };
    for (const [key, value] of Object.entries(input.metadata)) {
      params[`metadata[${key}]`] = value;
    }
    return this.parseSession(
      await this.client.post('/v1/checkout/sessions', params, input.idempotencyKey),
    );
  }

  async getSession(sessionId: string): Promise<StripeCheckoutSession> {
    return this.parseSession(
      await this.client.get(`/v1/checkout/sessions/${encodeURIComponent(sessionId)}`),
    );
  }

  /** Sends money back to the card; returns Stripe's refund identifier. */
  async refundPayment(
    paymentIntentId: string,
    amountCents: number,
    idempotencyKey: string,
  ): Promise<string> {
    const params: StripeFormParams = {
      payment_intent: paymentIntentId,
      amount: String(amountCents),
    };
    const refund = refundSchema.safeParse(
      await this.client.post('/v1/refunds', params, idempotencyKey),
    );
    if (!refund.success) throw invalidGatewayResponse();
    return refund.data.id;
  }

  /**
   * Authenticates a webhook delivery and returns the paid Checkout Session it
   * announces, or null for event types this application does not act on.
   */
  readPaidCheckoutSessionId(rawBody: Buffer, signatureHeader: string | undefined): string | null {
    const secret = this.config.getOrThrow<string>('STRIPE_WEBHOOK_SECRET');
    if (!isValidStripeSignature(rawBody, signatureHeader, secret)) {
      throw new BadRequestException({
        message: 'Webhook signature is not valid.',
        code: 'PAYMENT_WEBHOOK_SIGNATURE_INVALID',
      });
    }
    const event = webhookEventSchema.safeParse(this.parseJson(rawBody));
    if (!event.success || !CHECKOUT_PAID_EVENT_TYPES.includes(event.data.type)) return null;
    const sessionId = event.data.data.object.id;
    return STRIPE_CHECKOUT_SESSION_ID_PATTERN.test(sessionId) ? sessionId : null;
  }

  private parseJson(rawBody: Buffer): unknown {
    try {
      return JSON.parse(rawBody.toString('utf8'));
    } catch {
      return null;
    }
  }

  private parseSession(payload: unknown): StripeCheckoutSession {
    const parsed = checkoutSessionSchema.safeParse(payload);
    if (!parsed.success) throw invalidGatewayResponse();
    const session = parsed.data;
    return {
      id: session.id,
      status: session.status,
      isPaid: session.status === 'complete' && session.payment_status === 'paid',
      amountCents: session.amount_total,
      currency: session.currency.toUpperCase(),
      paymentIntentId: session.payment_intent,
      url: session.url,
      metadata: session.metadata ?? {},
    };
  }
}
