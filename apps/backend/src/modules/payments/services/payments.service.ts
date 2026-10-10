import { ReservationBillingService } from '../../reservations/services/reservation-billing.service';
import { PaymentStatementDto } from '../dto/payment-statement.dto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, QueryFailedError, type EntityManager } from 'typeorm';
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
    private readonly billing: ReservationBillingService,
    private readonly payments: PaymentsRepository,
    private readonly reservations: ReservationsService,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}
  async list(reservationId: string, user: AuthenticatedUser): Promise<PaymentResponseDto[]> {
    if (user.role === UserRole.ADMIN) await this.reservations.getPaymentContext(reservationId);
    else await this.reservations.getByCustomerId(reservationId, user.id);
    return (await this.payments.list(reservationId)).map(PaymentResponseDto.fromEntity);
  }
  async statement(reservationId: string, user: AuthenticatedUser): Promise<PaymentStatementDto> {
    if (user.role !== UserRole.ADMIN)
      await this.reservations.getByCustomerId(reservationId, user.id);
    return this.dataSource.transaction(async (manager) => {
      const context = await this.billing.getContext(reservationId, manager);
      const ledger = await this.payments.list(reservationId, manager);
      const byId = new Map(ledger.map((payment) => [payment.id, payment]));
      let rentalPaidCents = 0;
      let depositHeldCents = 0;
      for (const payment of ledger) {
        if (payment.status !== PaymentStatus.PAID) continue;
        const isRefund = payment.kind === PaymentKind.REFUND;
        const kind = isRefund ? byId.get(payment.originalPaymentId ?? '')?.kind : payment.kind;
        const cents = Math.round(payment.amount * 100) * (isRefund ? -1 : 1);
        if (kind === PaymentKind.RENTAL) rentalPaidCents += cents;
        if (kind === PaymentKind.DEPOSIT) depositHeldCents += cents;
      }
      return {
        reservationId,
        ...context,
        rentalPaid: rentalPaidCents / 100,
        rentalRemaining: Math.max(0, Math.round(context.totalDue * 100) - rentalPaidCents) / 100,
        depositHeld: depositHeldCents / 100,
        depositRemaining:
          Math.max(0, Math.round(context.depositAmount * 100) - depositHeldCents) / 100,
      };
    });
  }
  async create(input: CreatePaymentDto, actorUserId: string): Promise<PaymentResponseDto> {
    this.toCents(input.amount);
    return this.write(async (manager) => {
      const reservation = await this.reservations.getPaymentContext(input.reservationId, manager);
      if (!reservation.canCollectPayment) {
        throw new ConflictException(
          'Cannot create a payment for a cancelled or missed reservation',
        );
      }
      if (
        input.kind === PaymentKind.DEPOSIT &&
        Math.round(input.amount * 100) > Math.round(reservation.depositAmountSnapshot * 100)
      ) {
        throw new ConflictException('Deposit exceeds the agreed amount');
      }
      const payment = await this.payments.insert(manager, {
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
      await this.recordAudit(manager, payment, actorUserId, 'create_payment');
      return PaymentResponseDto.fromEntity(payment);
    });
  }
  async setStatus(
    id: string,
    status: PaymentStatus.PAID | PaymentStatus.FAILED,
    actorUserId: string,
  ): Promise<PaymentResponseDto> {
    const candidate = await this.payments.findById(id);
    if (candidate === null) throw new NotFoundException('Payment not found');
    return this.write(async (manager) => {
      const reservation = await this.reservations.getPaymentContext(
        candidate.reservationId,
        manager,
      );
      const payment = await this.payments.findForUpdate(manager, id);
      if (payment === null) throw new NotFoundException('Payment not found');
      if (payment.status === status) return PaymentResponseDto.fromEntity(payment);
      if (payment.status !== PaymentStatus.PENDING)
        throw new ConflictException('A processed payment cannot change status');
      if (status === PaymentStatus.PAID && !reservation.canCollectPayment) {
        throw new ConflictException('Cannot collect payment for a cancelled or missed reservation');
      }
      payment.status = status;
      payment.paidAt = status === PaymentStatus.PAID ? new Date() : null;
      payment.updatedAt = new Date();
      const saved = await this.payments.save(manager, payment);
      await this.recordAudit(manager, saved, actorUserId, 'update_payment_status');
      return PaymentResponseDto.fromEntity(saved);
    });
  }
  async refund(id: string, amount: number, actorUserId: string): Promise<PaymentResponseDto> {
    const cents = this.toCents(amount);
    const candidate = await this.payments.findById(id);
    if (candidate === null) throw new NotFoundException('Payment not found');
    return this.write(async (manager) => {
      await this.reservations.getPaymentContext(candidate.reservationId, manager);
      const original = await this.payments.findForUpdate(manager, id);
      if (original === null) throw new NotFoundException('Payment not found');
      if (original.status !== PaymentStatus.PAID || original.kind === PaymentKind.REFUND) {
        throw new ConflictException('Only a paid rental or deposit can be refunded');
      }
      const refunded = await this.payments.refundedAmount(manager, id);
      if (cents + Math.round(refunded * 100) > this.toCents(original.amount)) {
        throw new ConflictException('Refund exceeds the remaining paid amount');
      }
      const payment = await this.payments.insert(manager, {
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
      await this.recordAudit(manager, payment, actorUserId, 'refund_payment');
      return PaymentResponseDto.fromEntity(payment);
    });
  }
  private toCents(amount: number): number {
    const cents = Math.round(amount * 100);
    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > 99999999.99 ||
      Math.abs(amount * 100 - cents) > 0.000001
    ) {
      throw new BadRequestException('Amount must be positive with at most two decimal places');
    }
    return cents;
  }
  private async write<T>(operation: (manager: EntityManager) => Promise<T>): Promise<T> {
    try {
      return await this.dataSource.transaction(operation);
    } catch (error: unknown) {
      if (error instanceof QueryFailedError) {
        const cause: unknown = error.driverError;
        if (
          typeof cause === 'object' &&
          cause !== null &&
          'constraint' in cause &&
          [
            'payment_refund_limit',
            'payment_currency',
            'payment_rental_limit',
            'payment_deposit_limit',
          ].includes(String(cause.constraint))
        ) {
          throw new ConflictException(
            'Payment violates reservation currency, amount or refund rules',
          );
        }
      }
      throw error;
    }
  }
  private recordAudit(
    manager: EntityManager,
    payment: Payment,
    actorUserId: string,
    action: string,
  ): Promise<void> {
    return this.audit.record(
      {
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
      },
      manager,
    );
  }
}
