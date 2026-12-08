import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { z } from 'zod';

import { PaymentVoid } from '../entities/payment-void.entity';
import { Payment, PaymentKind, PaymentProvider, PaymentStatus } from '../entities/payment.entity';

@Injectable()
export class PaymentsRepository {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  private get repository(): Repository<Payment> {
    return this.txHost.tx.getRepository(Payment);
  }

  findById(id: string): Promise<Payment | null> {
    return this.withVoids().where('payment.id = :id', { id }).getOne();
  }

  findForUpdate(id: string): Promise<Payment | null> {
    return this.withVoids()
      .where('payment.id = :id', { id })
      .setLock('pessimistic_write', undefined, ['payment'])
      .getOne();
  }

  findByProviderReference(
    provider: PaymentProvider,
    providerReference: string,
  ): Promise<Payment | null> {
    return this.withVoids()
      .where('payment.provider = :provider', { provider })
      .andWhere('payment.providerReference = :providerReference', { providerReference })
      .getOne();
  }

  list(
    reservationId: string,
    page: number,
    limit: number,
    includeTotal = true,
  ): Promise<Payment[]> {
    return this.withVoids()
      .where('payment.reservationId = :reservationId', { reservationId })
      .orderBy('payment.createdAt', 'ASC')
      .addOrderBy('payment.id', 'ASC')
      .skip((page - 1) * limit)
      .take(limit + (includeTotal ? 0 : 1))
      .getMany();
  }

  count(reservationId: string): Promise<number> {
    return this.repository.countBy({ reservationId });
  }

  /** Net rental amount paid, using the shared PostgreSQL definition of the balance. */
  async rentalPaidCents(reservationId: string): Promise<number> {
    const rows: unknown = await this.repository.query(
      'SELECT reservation_rental_paid($1) * 100 AS cents',
      [reservationId],
    );
    const [row] = z.array(z.object({ cents: z.string() })).parse(rows);
    return Math.round(Number(row?.cents ?? 0));
  }

  /** Gross rental payments and refunds that still stand; voided refunds no longer count. */
  async ledgerTotalsCents(
    reservationId: string,
  ): Promise<{ readonly paidCents: number; readonly refundedCents: number }> {
    const row = await this.repository
      .createQueryBuilder('payment')
      .leftJoin(Payment, 'original', 'original.id = payment.originalPaymentId')
      .select(
        'COALESCE(SUM(payment.amount) FILTER (WHERE payment.kind = :rental), 0) * 100',
        'paid',
      )
      .addSelect(
        'COALESCE(SUM(payment.amount) FILTER (WHERE payment.kind = :refund AND original.kind = :rental), 0) * 100',
        'refunded',
      )
      .where('payment.reservationId = :reservationId', { reservationId })
      .andWhere('payment.status = :paid', { paid: PaymentStatus.PAID })
      .andWhere('NOT EXISTS (SELECT 1 FROM payment_voids v WHERE v."refundPaymentId" = payment.id)')
      .setParameters({ rental: PaymentKind.RENTAL, refund: PaymentKind.REFUND })
      .getRawOne<{ paid: string; refunded: string }>();
    return {
      paidCents: Math.round(Number(row?.paid ?? 0)),
      refundedCents: Math.round(Number(row?.refunded ?? 0)),
    };
  }

  async refundedAmount(originalPaymentId: string): Promise<number> {
    const row = await this.repository
      .createQueryBuilder('payment')
      .select('COALESCE(SUM(payment.amount), 0)', 'amount')
      .where('payment.originalPaymentId = :originalPaymentId', { originalPaymentId })
      .andWhere('payment.status = :status', { status: PaymentStatus.PAID })
      .andWhere('NOT EXISTS (SELECT 1 FROM payment_voids v WHERE v."refundPaymentId" = payment.id)')
      .getRawOne<{ amount: string }>();
    return Number(row?.amount ?? 0);
  }

  insert(input: Omit<Payment, 'id' | 'createdAt' | 'updatedAt'>): Promise<Payment> {
    const repository = this.repository;
    return repository.save(repository.create(input));
  }

  private withVoids() {
    return this.repository
      .createQueryBuilder('payment')
      .leftJoinAndMapOne(
        'payment.voidRecord',
        PaymentVoid,
        'voidRecord',
        'voidRecord.refundPaymentId = payment.id',
      );
  }
  async insertVoid(refundPaymentId: string, recordedBy: string): Promise<PaymentVoid> {
    const repository = this.txHost.tx.getRepository(PaymentVoid);
    return repository.save(repository.create({ refundPaymentId, recordedBy }));
  }

  save(payment: Payment): Promise<Payment> {
    return this.repository.save(payment);
  }
}
