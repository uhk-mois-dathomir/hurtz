import { TransactionHost, Transactional } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { loadPage, type PaginatedResponseDto } from '../../../common/dto/paginated-response.dto';
import { PaymentStatementDto } from '../dto/payment-statement.dto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { AuditSource } from '../../audit/entities/audit-log.entity';
import { AuditService } from '../../audit/services/audit.service';
import type { AuthenticatedUser } from '../../auth/types/authenticated-user';
import { UserRole } from '../../auth/entities/user.entity';
import { ReservationsService } from '../../reservations/services/reservations.service';
import { PaymentKind, PaymentStatus, Payment } from '../entities/payment.entity';
import { CreatePaymentDto } from '../dto/create-payment.dto';
import { PaymentResponseDto } from '../dto/payment-response.dto';
import { PaymentsRepository } from '../repositories/payments.repository';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly payments: PaymentsRepository,
    private readonly reservations: ReservationsService,
    private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>,
    private readonly audit: AuditService,
  ) {}
  async list(
    reservationId: string,
    user: AuthenticatedUser,
    page = 1,
    limit = 50,
    includeTotal = true,
  ): Promise<PaginatedResponseDto<PaymentResponseDto>> {
    if (user.role === UserRole.ADMIN) await this.reservations.getPaymentContext(reservationId);
    else await this.reservations.getByCustomerId(reservationId, user.id);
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
    if (user.role !== UserRole.ADMIN)
      await this.reservations.getByCustomerId(reservationId, user.id);
    return this.readStatement(reservationId);
  }
  async create(input: CreatePaymentDto, actorUserId: string): Promise<PaymentResponseDto> {
    this.toCents(input.amount);
    return this.write(async () => {
      const reservation = await this.reservations.getPaymentContext(input.reservationId);
      if (!reservation.canCollectPayment) {
        throw new ConflictException({
          message: 'Payments cannot be recorded for a cancelled or missed reservation.',
          code: 'PAYMENT_RESERVATION_CLOSED',
        });
      }
      await this.assertRentalPaymentFits(
        input.reservationId,
        this.toCents(input.amount),
        reservation,
      );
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
    });
  }
  async setStatus(
    id: string,
    status: PaymentStatus.PAID | PaymentStatus.FAILED,
    actorUserId: string,
  ): Promise<PaymentResponseDto> {
    const candidate = await this.payments.findById(id);
    if (candidate === null)
      throw new NotFoundException({ message: 'Payment not found.', code: 'PAYMENT_NOT_FOUND' });
    return this.write(async () => {
      const reservation = await this.reservations.getPaymentContext(candidate.reservationId);
      const payment = await this.payments.findForUpdate(id);
      if (payment === null)
        throw new NotFoundException({ message: 'Payment not found.', code: 'PAYMENT_NOT_FOUND' });
      if (payment.status === status) return PaymentResponseDto.fromEntity(payment);
      if (payment.status !== PaymentStatus.PENDING)
        throw new ConflictException({
          message: 'A processed payment cannot change status.',
          code: 'PAYMENT_ALREADY_PROCESSED',
        });
      if (status === PaymentStatus.PAID) {
        if (!reservation.canCollectPayment) {
          throw new ConflictException({
            message: 'Payment cannot be collected for a cancelled or missed reservation.',
            code: 'PAYMENT_RESERVATION_CLOSED',
          });
        }
        await this.assertRentalPaymentFits(
          payment.reservationId,
          this.toCents(payment.amount),
          reservation,
        );
      }
      payment.status = status;
      payment.paidAt = status === PaymentStatus.PAID ? new Date() : null;
      payment.updatedAt = new Date();
      const saved = await this.payments.save(payment);
      await this.recordAudit(saved, actorUserId, 'update_payment_status');
      return PaymentResponseDto.fromEntity(saved);
    });
  }
  async refund(id: string, amount: number, actorUserId: string): Promise<PaymentResponseDto> {
    const cents = this.toCents(amount);
    const candidate = await this.payments.findById(id);
    if (candidate === null)
      throw new NotFoundException({ message: 'Payment not found.', code: 'PAYMENT_NOT_FOUND' });
    return this.write(async () => {
      await this.reservations.getPaymentContext(candidate.reservationId);
      const original = await this.payments.findForUpdate(id);
      if (original === null)
        throw new NotFoundException({ message: 'Payment not found.', code: 'PAYMENT_NOT_FOUND' });
      if (original.status !== PaymentStatus.PAID || original.kind === PaymentKind.REFUND) {
        throw new ConflictException({
          message: 'Only a paid rental payment can be refunded.',
          code: 'PAYMENT_REFUND_SOURCE_INVALID',
        });
      }
      const refunded = await this.payments.refundedAmount(id);
      const remainingCents = this.toCents(original.amount) - Math.round(refunded * 100);
      if (cents > remainingCents) {
        throw new ConflictException({
          message: `Refund ${this.formatCents(cents, original.currency)} exceeds the refundable amount ${this.formatCents(remainingCents, original.currency)}.`,
          code: 'REFUND_EXCEEDS_REMAINING',
          params: { requestedCents: cents, remainingCents, currency: original.currency },
        });
      }
      const payment = await this.payments.insert({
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
      await this.recordAudit(payment, actorUserId, 'refund_payment');
      return PaymentResponseDto.fromEntity(payment);
    });
  }
  private async assertRentalPaymentFits(
    reservationId: string,
    amountCents: number,
    reservation: { readonly totalPrice: number; readonly currency: string },
  ): Promise<void> {
    const paidCents = await this.payments.rentalPaidCents(reservationId);
    const remainingCents = Math.max(0, Math.round(reservation.totalPrice * 100) - paidCents);
    if (amountCents > remainingCents) {
      throw new ConflictException({
        message: `Payment ${this.formatCents(amountCents, reservation.currency)} exceeds the remaining balance ${this.formatCents(remainingCents, reservation.currency)}. Enter a smaller amount or refresh the payment summary.`,
        code: 'PAYMENT_EXCEEDS_REMAINING',
        params: { requestedCents: amountCents, remainingCents, currency: reservation.currency },
      });
    }
  }

  private formatCents(cents: number, currency: string): string {
    return `${(cents / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
  }

  private toCents(amount: number): number {
    const cents = Math.round(amount * 100);
    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > 99999999.99 ||
      Math.abs(amount * 100 - cents) > 0.000001
    ) {
      throw new BadRequestException({
        message: 'Amount must be positive with at most two decimal places.',
        code: 'PAYMENT_INVALID_AMOUNT',
      });
    }
    return cents;
  }
  private async write<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await this.txHost.withTransaction(operation);
    } catch (error: unknown) {
      if (error instanceof QueryFailedError) {
        const cause: unknown = error.driverError;
        if (
          typeof cause === 'object' &&
          cause !== null &&
          'constraint' in cause &&
          ['payment_refund_limit', 'payment_currency', 'payment_rental_limit'].includes(
            String(cause.constraint),
          )
        ) {
          const constraint = String(cause.constraint);
          throw new ConflictException(
            constraint === 'payment_rental_limit'
              ? 'Payments exceed the rental price. Refresh the payment summary.'
              : constraint === 'payment_refund_limit'
                ? 'Refund exceeds the remaining paid amount.'
                : 'Payment currency does not match the reservation currency.',
          );
        }
      }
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
      rentalPaid: paidCents / 100,
      rentalRemaining: Math.max(0, Math.round(context.totalPrice * 100) - paidCents) / 100,
    };
  }
}
