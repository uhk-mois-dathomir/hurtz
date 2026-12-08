import { Transactional } from '@nestjs-cls/transactional';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { getDatabaseConstraintName } from '../../../common/database/postgres-errors';
import { loadPage, type PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { DEFAULT_PAGE, DEFAULT_PAGE_LIMIT } from '../../../common/dto/pagination';
import { UserWriteRateLimiter } from '../../../common/security/user-write-rate-limiter';
import { fromMoneyCents, moneyToCents, toMoneyCents } from '../../../common/validation/money';
import { StripeCheckoutService } from '../../../integrations/stripe/services/stripe-checkout.service';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { UserRole } from '../../auth/entities/user.entity';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import {
  ReservationsService,
  type ReservationPaymentContext,
} from '../../reservations/services/reservations.service';
import { CreateCardPaymentDto, CreatePaymentDto } from '../dto/create-payment.dto';
import { PaymentResponseDto } from '../dto/payment-response.dto';
import { RefundablePaymentResponseDto } from '../dto/refundable-payment-response.dto';
import { PaymentStatementDto } from '../dto/payment-statement.dto';
import {
  Payment,
  PaymentKind,
  PaymentMethod,
  PaymentProvider,
  PaymentStatus,
} from '../entities/payment.entity';
import { PaymentsRepository } from '../repositories/payments.repository';

const PAYMENT_INVALID_AMOUNT_ERROR = {
  message: 'Amount must be positive with at most two decimal places.',
  code: 'PAYMENT_INVALID_AMOUNT',
};

/**
 * Database constraints that back up the service-level balance checks when
 * concurrent requests race each other. Each one is reported as a 409 conflict.
 */
const PAYMENT_CONSTRAINT_MESSAGES = new Map<string, string | { code: string; message: string }>([
  ['payment_rental_limit', 'Payments exceed the rental price. Refresh the payment summary.'],
  ['payment_refund_limit', 'Refund exceeds the remaining paid amount.'],
  ['payment_currency', 'Payment currency does not match the reservation currency.'],
  [
    'refund_void_source',
    { code: 'REFUND_VOID_SOURCE_INVALID', message: 'Only a recorded paid refund can be voided.' },
  ],
  [
    'refund_void_total',
    {
      code: 'REFUND_VOID_EXCEEDS_TOTAL',
      message:
        'This refund has already been compensated by another payment. Voiding it would exceed the rental price.',
    },
  ],
]);

function paymentNotFoundException(): NotFoundException {
  return new NotFoundException({ message: 'Payment not found.', code: 'PAYMENT_NOT_FOUND' });
}

function findPaymentConstraintMessage(
  error: unknown,
): string | { code: string; message: string } | undefined {
  const constraint = getDatabaseConstraintName(error);
  return constraint === undefined ? undefined : PAYMENT_CONSTRAINT_MESSAGES.get(constraint);
}

function calculateRemainingRentalCents(totalPrice: number, paidCents: number): number {
  return Math.max(0, toMoneyCents(totalPrice) - paidCents);
}

/** Identifies the gateway object (payment intent or refund) behind a ledger entry. */
interface GatewayReference {
  readonly provider: PaymentProvider;
  readonly reference: string;
}

interface RefundTerms {
  readonly id: string;
  readonly reservationId: string;
  readonly amount: number;
  readonly refundCents: number;
  readonly actorUserId: string;
  readonly source: AuditSource;
}

interface NewRentalPayment {
  readonly reservationId: string;
  readonly method: PaymentMethod;
  readonly amount: number;
  readonly amountCents: number;
  readonly gateway?: GatewayReference;
}

/** A card payment the gateway has already collected and Hurtz still has to book. */
export interface CollectedGatewayPayment {
  readonly reservationId: string;
  readonly amountCents: number;
  readonly currency: string;
  readonly provider: PaymentProvider;
  readonly providerReference: string;
  /** The signed-in user who started the checkout. */
  readonly actorUserId: string;
}

/**
 * `rejected` means the money can no longer be booked (the balance was settled
 * another way, the price changed or the booking closed) and must be sent back.
 */
export type GatewayPaymentResult =
  | { readonly status: 'recorded'; readonly payment: PaymentResponseDto }
  | { readonly status: 'rejected' };

function formatMoney(cents: number, currency: string): string {
  const amount = fromMoneyCents(cents).toLocaleString('en-GB', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${amount} ${currency}`;
}

@Injectable()
export class PaymentsService {
  constructor(
    private readonly payments: PaymentsRepository,
    private readonly reservations: ReservationsService,
    private readonly audit: AuditService,
    private readonly writeLimiter: UserWriteRateLimiter,
    private readonly stripe: StripeCheckoutService,
  ) {}

  async list(
    reservationId: string,
    user: AuthenticatedUser,
    page = DEFAULT_PAGE,
    limit = DEFAULT_PAGE_LIMIT,
    includeTotal = true,
  ): Promise<PaginatedResponseDto<PaymentResponseDto>> {
    await this.assertCanReadPayments(reservationId, user);
    return loadPage(
      async () =>
        (await this.payments.list(reservationId, page, limit, includeTotal)).map(
          PaymentResponseDto.fromEntity,
        ),
      () => this.payments.count(reservationId),
      page,
      limit,
      includeTotal,
    );
  }

  async statement(reservationId: string, user: AuthenticatedUser): Promise<PaymentStatementDto> {
    if (user.role !== UserRole.ADMIN) {
      await this.reservations.getByCustomerId(reservationId, user.id);
    }
    return this.readStatement(reservationId);
  }

  async refundable(id: string): Promise<RefundablePaymentResponseDto> {
    const payment = await this.findPaymentOrThrow(id);
    const refunded = await this.payments.refundedAmount(id);
    return {
      paymentId: id,
      currency: payment.currency,
      remainingAmount:
        payment.kind === PaymentKind.RENTAL && payment.status === PaymentStatus.PAID
          ? fromMoneyCents(Math.max(0, toMoneyCents(payment.amount) - toMoneyCents(refunded)))
          : 0,
    };
  }

  /** Records cash or a bank transfer the administrator has actually received. */
  async create(
    input: CreatePaymentDto,
    actorUserId: string,
    source: AuditSource = AuditSource.REST,
  ): Promise<PaymentResponseDto> {
    const amountCents = moneyToCents(input.amount, false, PAYMENT_INVALID_AMOUNT_ERROR);
    return this.runPaymentWrite(() =>
      this.recordReceivedPayment({ ...input, amountCents }, actorUserId, source),
    );
  }

  /**
   * Records a card payment approved by the demo gateway. The card details never
   * reach the server; a customer may only settle the exact remaining balance of
   * their own booking, so a stale page cannot charge a different amount.
   * Once a real gateway is configured the simulation is refused, otherwise a
   * booking could be marked as paid without any money moving.
   */
  async recordCardPayment(
    input: CreateCardPaymentDto,
    user: AuthenticatedUser,
  ): Promise<PaymentResponseDto> {
    if (this.stripe.isEnabled()) {
      throw new ConflictException({
        message: 'Card payments are taken through the payment gateway checkout.',
        code: 'CARD_SIMULATION_DISABLED',
      });
    }
    const amountCents = moneyToCents(input.amount, false, PAYMENT_INVALID_AMOUNT_ERROR);
    const payment: NewRentalPayment = { ...input, method: PaymentMethod.CARD, amountCents };
    if (user.role !== UserRole.ADMIN) await this.writeLimiter.assertAllowed(user.id);
    return this.runPaymentWrite(() =>
      user.role === UserRole.ADMIN
        ? this.recordReceivedPayment(payment, user.id, AuditSource.REST)
        : this.recordCustomerCardPayment(payment, user.id),
    );
  }

  /**
   * Checks, before the customer is sent to the gateway, that the card payment
   * could be recorded right now: a customer pays exactly the remaining balance of
   * their own booking, an administrator any amount that still fits.
   */
  @Transactional()
  async assertCardPaymentCollectable(
    input: CreateCardPaymentDto,
    user: AuthenticatedUser,
  ): Promise<ReservationPaymentContext & { readonly amountCents: number }> {
    const amountCents = moneyToCents(input.amount, false, PAYMENT_INVALID_AMOUNT_ERROR);
    const isAdmin = user.role === UserRole.ADMIN;
    const reservation = isAdmin
      ? await this.reservations.getPaymentContext(input.reservationId)
      : await this.reservations.getPaymentContextForCustomer(input.reservationId, user.id);
    this.assertReservationAcceptsPayment(reservation);
    if (isAdmin) {
      await this.assertRentalPaymentFits(input.reservationId, amountCents, reservation);
    } else {
      await this.assertExactRemainingBalance(input.reservationId, amountCents, reservation);
    }
    return { ...reservation, amountCents };
  }

  /**
   * Books money the gateway has collected. Replaying the same gateway reference
   * returns the payment already recorded, so the browser return and the webhook
   * may both report one checkout.
   */
  async recordGatewayPayment(collected: CollectedGatewayPayment): Promise<GatewayPaymentResult> {
    try {
      return await this.insertGatewayPayment(collected);
    } catch (error: unknown) {
      // The trigger is the last line of defence against a concurrent ledger change.
      if (findPaymentConstraintMessage(error) !== undefined) return { status: 'rejected' };
      throw error;
    }
  }

  async setStatus(
    id: string,
    status: PaymentStatus.PAID | PaymentStatus.FAILED,
    actorUserId: string,
  ): Promise<PaymentResponseDto> {
    const { reservationId } = await this.findPaymentOrThrow(id);
    return this.runPaymentWrite(() =>
      this.updatePaymentStatus(id, reservationId, status, actorUserId),
    );
  }

  async refund(
    id: string,
    amount: number,
    actorUserId: string,
    source: AuditSource = AuditSource.REST,
  ): Promise<PaymentResponseDto> {
    const refundCents = moneyToCents(amount, false, PAYMENT_INVALID_AMOUNT_ERROR);
    const original = await this.findPaymentOrThrow(id);
    const { reservationId } = original;
    const terms = { id, reservationId, amount, refundCents, actorUserId, source };
    if (original.provider === null || original.providerReference === null) {
      return this.runPaymentWrite(() => this.refundPayment(terms));
    }
    return this.refundThroughGateway(terms, original.provider, original.providerReference);
  }

  /**
   * A gateway payment is refunded to the card first and booked second, because
   * the gateway call must not run inside the database transaction. The
   * idempotency key is derived from the refundable state, so retrying after a
   * failed ledger write reuses the same gateway refund instead of sending a second one.
   */
  private async refundThroughGateway(
    terms: RefundTerms,
    provider: PaymentProvider,
    paymentReference: string,
  ): Promise<PaymentResponseDto> {
    const alreadyRefundedCents = await this.runPaymentWrite(() =>
      this.readRefundedCentsForRefund(terms),
    );
    const refundReference = await this.stripe.refundPayment(
      paymentReference,
      terms.refundCents,
      `hurtz-refund-${terms.id}-${alreadyRefundedCents}-${terms.refundCents}`,
    );
    return this.runPaymentWrite(() =>
      this.refundPayment(terms, { provider, reference: refundReference }),
    );
  }

  async voidRefund(
    id: string,
    actorUserId: string,
    source: AuditSource = AuditSource.REST,
  ): Promise<PaymentResponseDto> {
    const { reservationId } = await this.findPaymentOrThrow(id);
    return this.runPaymentWrite(() =>
      this.recordRefundVoid(id, reservationId, actorUserId, source),
    );
  }

  @Transactional()
  private async recordRefundVoid(
    id: string,
    reservationId: string,
    actorUserId: string,
    source: AuditSource = AuditSource.REST,
  ): Promise<PaymentResponseDto> {
    const context = await this.reservations.getPaymentContext(reservationId);
    const payment = await this.findPaymentForUpdateOrThrow(id);
    if (payment.voidRecord) return PaymentResponseDto.fromEntity(payment);
    if (payment.provider !== null) {
      throw new ConflictException({
        code: 'REFUND_VOID_GATEWAY',
        message: 'A refund already sent to the card by the payment gateway cannot be voided.',
      });
    }
    if (payment.kind !== PaymentKind.REFUND || payment.status !== PaymentStatus.PAID) {
      throw new ConflictException({
        code: 'REFUND_VOID_SOURCE_INVALID',
        message: 'Only a recorded paid refund can be voided.',
      });
    }
    const paidCents = await this.payments.rentalPaidCents(reservationId);
    if (paidCents + toMoneyCents(payment.amount) > toMoneyCents(context.totalPrice)) {
      throw new ConflictException({
        code: 'REFUND_VOID_EXCEEDS_TOTAL',
        message:
          'This refund has already been compensated by another payment. Voiding it would exceed the rental price.',
      });
    }
    const correction = await this.payments.insertVoid(id, actorUserId);
    await this.audit.record({
      actorUserId,
      source,
      action: 'void_refund',
      entityType: 'payment',
      entityId: id,
      metadata: {
        reservationId,
        originalPaymentId: payment.originalPaymentId,
        amount: payment.amount,
        currency: payment.currency,
        voidedAt: correction.createdAt.toISOString(),
      },
    });
    payment.voidRecord = correction;
    return PaymentResponseDto.fromEntity(payment);
  }

  @Transactional()
  private async recordCustomerCardPayment(
    payment: NewRentalPayment,
    customerUserId: string,
  ): Promise<PaymentResponseDto> {
    const reservation = await this.reservations.getPaymentContextForCustomer(
      payment.reservationId,
      customerUserId,
    );
    this.assertReservationAcceptsPayment(reservation);
    await this.assertExactRemainingBalance(payment.reservationId, payment.amountCents, reservation);
    return this.insertPaidRentalPayment(payment, reservation, customerUserId, AuditSource.REST);
  }

  @Transactional()
  private async insertGatewayPayment(
    collected: CollectedGatewayPayment,
  ): Promise<GatewayPaymentResult> {
    // Locks the reservation, so two confirmations of one checkout run one after the other.
    const reservation = await this.reservations.getPaymentContext(collected.reservationId);
    const existing = await this.payments.findByProviderReference(
      collected.provider,
      collected.providerReference,
    );
    if (existing !== null) {
      return { status: 'recorded', payment: PaymentResponseDto.fromEntity(existing) };
    }
    const paidCents = await this.payments.rentalPaidCents(collected.reservationId);
    const remainingCents = calculateRemainingRentalCents(reservation.totalPrice, paidCents);
    if (
      !reservation.canCollectPayment ||
      collected.currency !== reservation.currency ||
      collected.amountCents <= 0 ||
      collected.amountCents > remainingCents
    ) {
      return { status: 'rejected' };
    }
    const payment = await this.insertPaidRentalPayment(
      {
        reservationId: collected.reservationId,
        method: PaymentMethod.CARD,
        amount: fromMoneyCents(collected.amountCents),
        amountCents: collected.amountCents,
        gateway: { provider: collected.provider, reference: collected.providerReference },
      },
      reservation,
      collected.actorUserId,
      AuditSource.REST,
    );
    return { status: 'recorded', payment };
  }

  @Transactional()
  private async recordReceivedPayment(
    payment: NewRentalPayment,
    actorUserId: string,
    source: AuditSource,
  ): Promise<PaymentResponseDto> {
    const reservation = await this.reservations.getPaymentContext(payment.reservationId);
    this.assertReservationAcceptsPayment(reservation);
    await this.assertRentalPaymentFits(payment.reservationId, payment.amountCents, reservation);
    return this.insertPaidRentalPayment(payment, reservation, actorUserId, source);
  }

  private async insertPaidRentalPayment(
    payment: NewRentalPayment,
    reservation: ReservationPaymentContext,
    actorUserId: string,
    source: AuditSource,
  ): Promise<PaymentResponseDto> {
    const recorded = await this.payments.insert({
      reservationId: payment.reservationId,
      kind: PaymentKind.RENTAL,
      amount: payment.amount,
      currency: reservation.currency,
      method: payment.method,
      status: PaymentStatus.PAID,
      originalPaymentId: null,
      paidAt: new Date(),
      recordedBy: actorUserId,
      provider: payment.gateway?.provider ?? null,
      providerReference: payment.gateway?.reference ?? null,
    });
    await this.recordAudit(recorded, actorUserId, 'record_payment', source);
    return PaymentResponseDto.fromEntity(recorded);
  }

  private assertReservationAcceptsPayment(reservation: ReservationPaymentContext): void {
    if (reservation.canCollectPayment) return;
    throw new ConflictException({
      message: 'Payments cannot be recorded for a cancelled or missed reservation.',
      code: 'PAYMENT_RESERVATION_CLOSED',
    });
  }

  @Transactional()
  private async updatePaymentStatus(
    id: string,
    reservationId: string,
    status: PaymentStatus.PAID | PaymentStatus.FAILED,
    actorUserId: string,
  ): Promise<PaymentResponseDto> {
    // Lock order: reservation first, then the payment row.
    const reservation = await this.reservations.getPaymentContext(reservationId);
    const payment = await this.findPaymentForUpdateOrThrow(id);
    if (payment.status === status) return PaymentResponseDto.fromEntity(payment);
    if (payment.status !== PaymentStatus.PENDING) {
      throw new ConflictException({
        message: 'A processed payment cannot change status.',
        code: 'PAYMENT_ALREADY_PROCESSED',
      });
    }
    if (status === PaymentStatus.PAID) {
      await this.assertPaymentCanBeCollected(payment, reservation);
    }

    const now = new Date();
    payment.status = status;
    payment.paidAt = status === PaymentStatus.PAID ? now : null;
    payment.updatedAt = now;
    const saved = await this.payments.save(payment);
    await this.recordAudit(saved, actorUserId, 'update_payment_status');
    return PaymentResponseDto.fromEntity(saved);
  }

  @Transactional()
  private async refundPayment(
    terms: RefundTerms,
    gateway?: GatewayReference,
  ): Promise<PaymentResponseDto> {
    if (gateway !== undefined) {
      const booked = await this.payments.findByProviderReference(
        gateway.provider,
        gateway.reference,
      );
      if (booked !== null) return PaymentResponseDto.fromEntity(booked);
    }
    const original = await this.lockRefundSource(terms);
    await this.readRefundedCentsWithin(original, terms.refundCents);
    const refundPayment = await this.payments.insert({
      reservationId: original.reservationId,
      kind: PaymentKind.REFUND,
      status: PaymentStatus.PAID,
      amount: terms.amount,
      currency: original.currency,
      method: original.method,
      originalPaymentId: original.id,
      paidAt: new Date(),
      recordedBy: terms.actorUserId,
      provider: gateway?.provider ?? null,
      providerReference: gateway?.reference ?? null,
    });
    await this.recordAudit(refundPayment, terms.actorUserId, 'refund_payment', terms.source);
    return PaymentResponseDto.fromEntity(refundPayment);
  }

  /** Validates a refund before the gateway is asked to send the money back. */
  @Transactional()
  private async readRefundedCentsForRefund(terms: RefundTerms): Promise<number> {
    return this.readRefundedCentsWithin(await this.lockRefundSource(terms), terms.refundCents);
  }

  private async lockRefundSource(terms: RefundTerms): Promise<Payment> {
    // Lock order: reservation first, then the original payment row.
    await this.reservations.getPaymentContext(terms.reservationId);
    const original = await this.findPaymentForUpdateOrThrow(terms.id);
    if (original.status !== PaymentStatus.PAID || original.kind === PaymentKind.REFUND) {
      throw new ConflictException({
        message: 'Only a paid rental payment can be refunded.',
        code: 'PAYMENT_REFUND_SOURCE_INVALID',
      });
    }
    return original;
  }

  /** Administrators may read any ledger; customers only the ledger of their own reservation. */
  private async assertCanReadPayments(
    reservationId: string,
    user: AuthenticatedUser,
  ): Promise<void> {
    if (user.role === UserRole.ADMIN) {
      await this.reservations.getPaymentContext(reservationId);
      return;
    }
    await this.reservations.getByCustomerId(reservationId, user.id);
  }

  private async findPaymentOrThrow(id: string): Promise<Payment> {
    const payment = await this.payments.findById(id);
    if (payment === null) throw paymentNotFoundException();
    return payment;
  }

  private async findPaymentForUpdateOrThrow(id: string): Promise<Payment> {
    const payment = await this.payments.findForUpdate(id);
    if (payment === null) throw paymentNotFoundException();
    return payment;
  }

  private async assertPaymentCanBeCollected(
    payment: Payment,
    reservation: ReservationPaymentContext,
  ): Promise<void> {
    this.assertReservationAcceptsPayment(reservation);
    await this.assertRentalPaymentFits(
      payment.reservationId,
      toMoneyCents(payment.amount),
      reservation,
    );
  }

  private async assertRentalPaymentFits(
    reservationId: string,
    amountCents: number,
    reservation: Pick<ReservationPaymentContext, 'totalPrice' | 'currency'>,
  ): Promise<void> {
    const paidCents = await this.payments.rentalPaidCents(reservationId);
    const remainingCents = calculateRemainingRentalCents(reservation.totalPrice, paidCents);
    if (amountCents <= remainingCents) return;

    const { currency } = reservation;
    throw new ConflictException({
      message: `Payment ${formatMoney(amountCents, currency)} exceeds the remaining balance ${formatMoney(remainingCents, currency)}. Enter a smaller amount or refresh the payment summary.`,
      code: 'PAYMENT_EXCEEDS_REMAINING',
      params: { requestedCents: amountCents, remainingCents, currency },
    });
  }

  private async assertExactRemainingBalance(
    reservationId: string,
    amountCents: number,
    reservation: Pick<ReservationPaymentContext, 'totalPrice' | 'currency'>,
  ): Promise<void> {
    const paidCents = await this.payments.rentalPaidCents(reservationId);
    const remainingCents = calculateRemainingRentalCents(reservation.totalPrice, paidCents);
    if (amountCents === remainingCents) return;
    throw new ConflictException({
      message: `The amount to pay is now ${formatMoney(remainingCents, reservation.currency)}. Review the updated balance before paying.`,
      code: 'PAYMENT_AMOUNT_CHANGED',
      params: { remainingCents, currency: reservation.currency },
    });
  }

  /** Returns what was already refunded from the payment once the new refund is known to fit. */
  private async readRefundedCentsWithin(original: Payment, refundCents: number): Promise<number> {
    const alreadyRefundedCents = toMoneyCents(await this.payments.refundedAmount(original.id));
    const remainingCents = toMoneyCents(original.amount) - alreadyRefundedCents;
    if (refundCents <= remainingCents) return alreadyRefundedCents;

    const { currency } = original;
    throw new ConflictException({
      message: `Refund ${formatMoney(refundCents, currency)} exceeds the refundable amount ${formatMoney(remainingCents, currency)}.`,
      code: 'REFUND_EXCEEDS_REMAINING',
      params: { requestedCents: refundCents, remainingCents, currency },
    });
  }

  /** Maps database payment constraint violations to HTTP 409 Conflict. */
  private async runPaymentWrite<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error: unknown) {
      const constraintMessage = findPaymentConstraintMessage(error);
      if (constraintMessage !== undefined) throw new ConflictException(constraintMessage);
      throw error;
    }
  }

  private recordAudit(
    payment: Payment,
    actorUserId: string,
    action: string,
    source: AuditSource = AuditSource.REST,
  ): Promise<void> {
    return this.audit.record({
      actorUserId,
      source,
      action,
      entityType: 'payment',
      entityId: payment.id,
      metadata: {
        reservationId: payment.reservationId,
        kind: payment.kind,
        method: payment.method,
        amount: payment.amount,
        currency: payment.currency,
        status: payment.status,
        provider: payment.provider,
        providerReference: payment.providerReference,
      },
    });
  }

  @Transactional()
  private async readStatement(reservationId: string): Promise<PaymentStatementDto> {
    const context = await this.reservations.getPaymentContext(reservationId);
    const ledger = await this.payments.ledgerTotalsCents(reservationId);
    const netPaidCents = ledger.paidCents - ledger.refundedCents;
    const balance = this.reservations.calculateBalance(context, netPaidCents);
    return {
      reservationId,
      currency: context.currency,
      bookedPrice: context.bookedTotalPrice,
      priceChange: fromMoneyCents(
        toMoneyCents(context.totalPrice) - toMoneyCents(context.bookedTotalPrice),
      ),
      currentPrice: context.totalPrice,
      amountDue: balance.amountDue,
      totalPaid: fromMoneyCents(ledger.paidCents),
      totalRefunded: fromMoneyCents(ledger.refundedCents),
      paidAmount: balance.paidAmount,
      remainingAmount: balance.remainingAmount,
      overpaidAmount: balance.overpaidAmount,
      paymentStatus: balance.paymentStatus,
      canCollectPayment: context.canCollectPayment && balance.remainingAmount > 0,
    };
  }
}
