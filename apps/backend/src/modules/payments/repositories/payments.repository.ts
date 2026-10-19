import { TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterTypeOrm } from '@nestjs-cls/transactional-adapter-typeorm';
import { Injectable } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { Payment, PaymentKind, PaymentStatus } from '../entities/payment.entity';
@Injectable()
export class PaymentsRepository {
  constructor(private readonly txHost: TransactionHost<TransactionalAdapterTypeOrm>) {}

  private get repository(): Repository<Payment> {
    return this.txHost.tx.getRepository(Payment);
  }

  findById(id: string): Promise<Payment | null> {
    return this.repository.findOneBy({ id });
  }
  findForUpdate(id: string): Promise<Payment | null> {
    return this.txHost.tx
      .getRepository(Payment)
      .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
  }
  list(
    reservationId: string,
    page: number,
    limit: number,
    includeTotal = true,
  ): Promise<Payment[]> {
    return this.repository.find({
      where: { reservationId },
      order: { createdAt: 'ASC', id: 'ASC' },
      skip: (page - 1) * limit,
      take: limit + (includeTotal ? 0 : 1),
    });
  }

  count(reservationId: string): Promise<number> {
    return this.repository.countBy({ reservationId });
  }

  async rentalPaidCents(reservationId: string): Promise<number> {
    const row = await this.txHost.tx
      .getRepository(Payment)
      .createQueryBuilder('payment')
      .leftJoin(Payment, 'original', 'original.id = payment.originalPaymentId')
      .select(
        `COALESCE(SUM(CASE
        WHEN payment.kind = :rental THEN payment.amount
        WHEN payment.kind = :refund AND original.kind = :rental THEN -payment.amount
        ELSE 0 END), 0) * 100`,
        'cents',
      )
      .where('payment.reservationId = :reservationId', { reservationId })
      .andWhere('payment.status = :paid', { paid: PaymentStatus.PAID })
      .setParameters({ rental: PaymentKind.RENTAL, refund: PaymentKind.REFUND })
      .getRawOne<{ cents: string }>();
    return Number(row?.cents ?? 0);
  }
  async refundedAmount(originalPaymentId: string): Promise<number> {
    const row = await this.txHost.tx
      .getRepository(Payment)
      .createQueryBuilder('payment')
      .select('COALESCE(SUM(payment.amount), 0)', 'amount')
      .where('payment.originalPaymentId = :originalPaymentId', { originalPaymentId })
      .andWhere('payment.status = :status', { status: PaymentStatus.PAID })
      .getRawOne<{ amount: string }>();
    return Number(row?.amount ?? 0);
  }
  insert(input: Omit<Payment, 'id' | 'createdAt' | 'updatedAt'>): Promise<Payment> {
    const repository = this.txHost.tx.getRepository(Payment);
    return repository.save(repository.create(input));
  }
  save(payment: Payment): Promise<Payment> {
    return this.txHost.tx.getRepository(Payment).save(payment);
  }
}
