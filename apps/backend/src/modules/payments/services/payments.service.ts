import { Transactional } from '@nestjs-cls/transactional';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';

import { getDatabaseConstraintName } from '../../../common/database/postgres-errors';
import { loadPage, type PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { DEFAULT_PAGE, DEFAULT_PAGE_LIMIT } from '../../../common/dto/pagination';
import { fromMoneyCents, moneyToCents, toMoneyCents } from '../../../common/validation/money';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import { UserRole } from '../../auth/entities/user.entity';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import {
  ReservationsService,
  type ReservationPaymentContext,
} from '../../reservations/services/reservations.service';
import { CreatePaymentDto } from '../dto/create-payment.dto';
import { PaymentResponseDto } from '../dto/payment-response.dto';
import { RefundablePaymentResponseDto } from '../dto/refundable-payment-response.dto';
import { PaymentStatementDto } from '../dto/payment-statement.dto';
import { Payment, PaymentKind, PaymentMethod, PaymentStatus } from '../entities/payment.entity';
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

  /** A failed status update rolls back the created payment and both audit entries. */
  @Transactional()
  async recordSimulated(input: CreatePaymentDto, actorUserId: string): Promise<PaymentResponseDto> {
    const payment = await this.create(
      { ...input, kind: PaymentKind.RENTAL, method: PaymentMethod.SIMULATED },
      actorUserId,
    );
    return this.setStatus(payment.id, PaymentStatus.PAID, actorUserId);
  }

  async create(input: CreatePaymentDto, actorUserId: string): Promise<PaymentResponseDto> {
    const amountCents = moneyToCents(input.amount, false, PAYMENT_INVALID_AMOUNT_ERROR);
    return this.runPaymentWrite(() => this.createPayment(input, amountCents, actorUserId));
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

  async refund(id: string, amount: number, actorUserId: string): Promise<PaymentResponseDto> {
    const refundCents = moneyToCents(amount, false, PAYMENT_INVALID_AMOUNT_ERROR);
    const { reservationId } = await this.findPaymentOrThrow(id);
    return this.runPaymentWrite(() =>
      this.refundPayment(id, reservationId, amount, refundCents, actorUserId),
    );
  }

  async voidRefund(id: string, actorUserId: string): Promise<PaymentResponseDto> {
    const { reservationId } = await this.findPaymentOrThrow(id);
    return this.runPaymentWrite(() => this.recordRefundVoid(id, reservationId, actorUserId));
  }

  @Transactional()
  private async recordRefundVoid(
    id: string,
    reservationId: string,
    actorUserId: string,
  ): Promise<PaymentResponseDto> {
    const context = await this.reservations.getPaymentContext(reservationId);
    const payment = await this.findPaymentForUpdateOrThrow(id);
    if (payment.voidRecord) return PaymentResponseDto.fromEntity(payment);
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
      source: AuditSource.REST,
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
  private async createPayment(
    input: CreatePaymentDto,
    amountCents: number,
    actorUserId: string,
  ): Promise<PaymentResponseDto> {
    const reservation = await this.reservations.getPaymentContext(input.reservationId);
    if (!reservation.canCollectPayment) {
      throw new ConflictException({
        message: 'Payments cannot be recorded for a cancelled or missed reservation.',
        code: 'PAYMENT_RESERVATION_CLOSED',
      });
    }
    await this.assertRentalPaymentFits(input.reservationId, amountCents, reservation);
    const payment = await this.payments.insert({
      reservationId: input.reservationId,
      kind: input.kind,
      amount: input.amount,
      currency: reservation.currency,
      method: input.method,
      status: PaymentStatus.PENDING,
      originalPaymentId: null,
      paidAt: null,
      recordedBy: actorUserId,
    });
    await this.recordAudit(payment, actorUserId, 'create_payment');
    return PaymentResponseDto.fromEntity(payment);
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
    id: string,
    reservationId: string,
    amount: number,
    refundCents: number,
    actorUserId: string,
  ): Promise<PaymentResponseDto> {
    // Lock order: reservation first, then the original payment row.
    await this.reservations.getPaymentContext(reservationId);
    const original = await this.findPaymentForUpdateOrThrow(id);
    if (original.status !== PaymentStatus.PAID || original.kind === PaymentKind.REFUND) {
      throw new ConflictException({
        message: 'Only a paid rental payment can be refunded.',
        code: 'PAYMENT_REFUND_SOURCE_INVALID',
      });
    }
    await this.assertRefundFits(original, refundCents);
    const refundPayment = await this.payments.insert({
      reservationId: original.reservationId,
      kind: PaymentKind.REFUND,
      status: PaymentStatus.PAID,
      amount,
      currency: original.currency,
      method: original.method,
      originalPaymentId: original.id,
      paidAt: new Date(),
      recordedBy: actorUserId,
    });
    await this.recordAudit(refundPayment, actorUserId, 'refund_payment');
    return PaymentResponseDto.fromEntity(refundPayment);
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
    if (!reservation.canCollectPayment) {
      throw new ConflictException({
        message: 'Payment cannot be collected for a cancelled or missed reservation.',
        code: 'PAYMENT_RESERVATION_CLOSED',
      });
    }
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

  private async assertRefundFits(original: Payment, refundCents: number): Promise<void> {
    const alreadyRefunded = await this.payments.refundedAmount(original.id);
    const remainingCents = toMoneyCents(original.amount) - toMoneyCents(alreadyRefunded);
    if (refundCents <= remainingCents) return;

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

  private recordAudit(payment: Payment, actorUserId: string, action: string): Promise<void> {
    return this.audit.record({
      actorUserId,
      source: AuditSource.REST,
      action,
      entityType: 'payment',
      entityId: payment.id,
      metadata: {
        reservationId: payment.reservationId,
        kind: payment.kind,
        amount: payment.amount,
        currency: payment.currency,
        status: payment.status,
      },
    });
  }

  @Transactional()
  private async readStatement(reservationId: string): Promise<PaymentStatementDto> {
    const context = await this.reservations.getPaymentContext(reservationId);
    const paidCents = await this.payments.rentalPaidCents(reservationId);
    return {
      reservationId,
      currency: context.currency,
      baseRent: context.totalPrice,
      totalDue: context.totalPrice,
      rentalPaid: fromMoneyCents(paidCents),
      rentalRemaining: fromMoneyCents(calculateRemainingRentalCents(context.totalPrice, paidCents)),
    };
  }
}
