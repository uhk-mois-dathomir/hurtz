import { randomUUID } from 'node:crypto';

import { ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';

import { parseAllowedOrigins } from '../../../common/security/origin-policy';
import { UserWriteRateLimiter } from '../../../common/security/user-write-rate-limiter';
import {
  StripeCheckoutService,
  type StripeCheckoutSession,
} from '../../../integrations/stripe/services/stripe-checkout.service';
import { UserRole } from '../../auth/entities/user.entity';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import {
  CardGateway,
  CardGatewayResponseDto,
  CheckoutSessionResponseDto,
  CheckoutSessionStatus,
  CheckoutSessionStatusDto,
  CreateCheckoutSessionDto,
} from '../dto/card-checkout.dto';
import { PaymentProvider } from '../entities/payment.entity';
import { PaymentsService } from './payments.service';

/** Stripe replaces this placeholder in the return URL with the finished session's id. */
const SESSION_ID_PLACEHOLDER = '{CHECKOUT_SESSION_ID}';

/**
 * Currencies Stripe charges without a minor unit. The ledger works in hundredths,
 * so these would be charged a hundred times too much and are refused instead.
 */
const ZERO_DECIMAL_CURRENCIES: ReadonlySet<string> = new Set([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'JPY',
  'KMF',
  'KRW',
  'MGA',
  'PYG',
  'RWF',
  'UGX',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
]);

/** What Hurtz attaches to a checkout so the finished payment can be booked without trusting the browser. */
const checkoutMetadataSchema = z.object({
  reservationId: z.uuid(),
  userId: z.uuid(),
});

type CheckoutMetadata = z.infer<typeof checkoutMetadataSchema>;

function checkoutNotFoundException(): NotFoundException {
  return new NotFoundException({
    message: 'Checkout session not found.',
    code: 'CHECKOUT_SESSION_NOT_FOUND',
  });
}

/** Takes card payments through Stripe Checkout (test mode) and books the result in the ledger. */
@Injectable()
export class CardCheckoutService {
  private readonly logger = new Logger(CardCheckoutService.name);

  constructor(
    private readonly payments: PaymentsService,
    private readonly stripe: StripeCheckoutService,
    private readonly writeLimiter: UserWriteRateLimiter,
    private readonly config: ConfigService,
  ) {}

  getGateway(): CardGatewayResponseDto {
    return { gateway: this.stripe.isEnabled() ? CardGateway.STRIPE : CardGateway.SIMULATION };
  }

  /** Validates the amount against the ledger, then opens a hosted payment page for it. */
  async createSession(
    input: CreateCheckoutSessionDto,
    user: AuthenticatedUser,
    requestOrigin: string | undefined,
  ): Promise<CheckoutSessionResponseDto> {
    this.assertGatewayEnabled();
    if (user.role !== UserRole.ADMIN) await this.writeLimiter.assertAllowed(user.id);
    const reservation = await this.payments.assertCardPaymentCollectable(input, user);
    if (ZERO_DECIMAL_CURRENCIES.has(reservation.currency)) {
      throw new ConflictException({
        message: `Card payments in ${reservation.currency} are not supported.`,
        code: 'PAYMENT_CURRENCY_UNSUPPORTED',
      });
    }
    const returnUrl = this.resolveOrigin(requestOrigin) + input.returnPath;
    const metadata: CheckoutMetadata = { reservationId: reservation.id, userId: user.id };
    const session = await this.stripe.createSession({
      amountCents: reservation.amountCents,
      currency: reservation.currency,
      productName: `Hurtz rental ${reservation.reservationNumber}`,
      successUrl: `${returnUrl}?checkout=success&session_id=${SESSION_ID_PLACEHOLDER}`,
      cancelUrl: `${returnUrl}?checkout=cancelled`,
      metadata,
      // Every checkout is a new Stripe object; the key only makes this one request safe to retry.
      idempotencyKey: randomUUID(),
    });
    if (session.url === null) {
      throw new ConflictException({
        message: 'The payment page is no longer available. Start the payment again.',
        code: 'CHECKOUT_SESSION_CLOSED',
      });
    }
    return { url: session.url };
  }

  /** Called when the browser returns from the gateway; only the user who started the checkout may ask. */
  async confirm(sessionId: string, user: AuthenticatedUser): Promise<CheckoutSessionStatusDto> {
    this.assertGatewayEnabled();
    const session = await this.findSessionOrThrow(sessionId);
    const metadata = checkoutMetadataSchema.safeParse(session.metadata);
    if (!metadata.success) throw checkoutNotFoundException();
    if (user.role !== UserRole.ADMIN && metadata.data.userId !== user.id) {
      throw checkoutNotFoundException();
    }
    return this.settle(session, metadata.data);
  }

  /** Books a checkout Stripe reports as paid, in case the browser never came back. */
  async handleWebhook(rawBody: Buffer, signatureHeader: string | undefined): Promise<void> {
    if (!this.stripe.isWebhookEnabled()) {
      throw new NotFoundException({
        message: 'Payment webhooks are not configured.',
        code: 'PAYMENT_WEBHOOK_DISABLED',
      });
    }
    const sessionId = this.stripe.readPaidCheckoutSessionId(rawBody, signatureHeader);
    if (sessionId === null) return;
    // The session is read back from Stripe, so the event body is never the source of the amount.
    const session = await this.stripe.getSession(sessionId);
    const metadata = checkoutMetadataSchema.safeParse(session.metadata);
    // The Stripe account may host checkouts that were not created by Hurtz.
    if (!metadata.success) return;
    await this.settle(session, metadata.data);
  }

  private async settle(
    session: StripeCheckoutSession,
    metadata: CheckoutMetadata,
  ): Promise<CheckoutSessionStatusDto> {
    if (session.status === 'expired') {
      return { status: CheckoutSessionStatus.EXPIRED, payment: null };
    }
    if (!session.isPaid || session.paymentIntentId === null) {
      return { status: CheckoutSessionStatus.OPEN, payment: null };
    }
    const result = await this.payments.recordGatewayPayment({
      reservationId: metadata.reservationId,
      amountCents: session.amountCents,
      currency: session.currency,
      provider: PaymentProvider.STRIPE,
      providerReference: session.paymentIntentId,
      actorUserId: metadata.userId,
    });
    if (result.status === 'recorded') {
      return { status: CheckoutSessionStatus.PAID, payment: result.payment };
    }
    await this.returnUnbookableMoney(session, session.paymentIntentId, metadata);
    return { status: CheckoutSessionStatus.REFUNDED, payment: null };
  }

  /** The key is fixed per payment, so a replayed confirmation never refunds twice. */
  private async returnUnbookableMoney(
    session: StripeCheckoutSession,
    paymentIntentId: string,
    metadata: CheckoutMetadata,
  ): Promise<void> {
    await this.stripe.refundPayment(
      paymentIntentId,
      session.amountCents,
      `hurtz-unbookable-${paymentIntentId}`,
    );
    this.logger.warn(
      `Checkout ${session.id} for reservation ${metadata.reservationId} could not be booked and was refunded.`,
    );
  }

  private async findSessionOrThrow(sessionId: string): Promise<StripeCheckoutSession> {
    try {
      return await this.stripe.getSession(sessionId);
    } catch (error: unknown) {
      if (error instanceof NotFoundException) throw checkoutNotFoundException();
      throw error;
    }
  }

  private assertGatewayEnabled(): void {
    if (this.stripe.isEnabled()) return;
    throw new ConflictException({
      message: 'The card payment gateway is not configured.',
      code: 'CARD_GATEWAY_NOT_CONFIGURED',
    });
  }

  /** The return address is one of the configured browser origins, never a caller-supplied host. */
  private resolveOrigin(requestOrigin: string | undefined): string {
    const allowedOrigins = parseAllowedOrigins(this.config.getOrThrow<string>('CORS_ORIGIN'));
    if (requestOrigin !== undefined && allowedOrigins.has(requestOrigin)) return requestOrigin;
    const [fallback] = allowedOrigins;
    if (fallback === undefined) throw new Error('CORS_ORIGIN has no origin to return to');
    return fallback;
  }
}
