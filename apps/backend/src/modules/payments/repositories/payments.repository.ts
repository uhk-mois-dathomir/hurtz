import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { Payment, PaymentKind, PaymentStatus } from '../entities/payment.entity';
@Injectable()
export class PaymentsRepository {
  constructor(@InjectRepository(Payment) private readonly repository: Repository<Payment>) {}
  findById(id: string): Promise<Payment | null> {
    return this.repository.findOneBy({ id });
  }
  findForUpdate(manager: EntityManager, id: string): Promise<Payment | null> {
    return manager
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

  async rentalPaidCents(manager: EntityManager, reservationId: string): Promise<number> {
    const row = await manager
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
  async refundedAmount(manager: EntityManager, originalPaymentId: string): Promise<number> {
    const row = await manager
      .getRepository(Payment)
      .createQueryBuilder('payment')
      .select('COALESCE(SUM(payment.amount), 0)', 'amount')
      .where('payment.originalPaymentId = :originalPaymentId', { originalPaymentId })
      .andWhere('payment.status = :status', { status: PaymentStatus.PAID })
      .getRawOne<{ amount: string }>();
    return Number(row?.amount ?? 0);
  }
  insert(
    manager: EntityManager,
    input: Omit<Payment, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<Payment> {
    const repository = manager.getRepository(Payment);
    return repository.save(repository.create(input));
  }
  save(manager: EntityManager, payment: Payment): Promise<Payment> {
    return manager.getRepository(Payment).save(payment);
  }
}
