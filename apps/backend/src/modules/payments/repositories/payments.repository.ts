import { DepositApplication } from '../entities/deposit-application.entity';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { Payment, PaymentStatus } from '../entities/payment.entity';
@Injectable()
export class PaymentsRepository {
  constructor(@InjectRepository(Payment) private readonly repository: Repository<Payment>) {}
  listDepositApplications(
    manager: EntityManager,
    reservationId: string,
  ): Promise<DepositApplication[]> {
    return manager
      .getRepository(DepositApplication)
      .find({ where: { reservationId }, order: { createdAt: 'ASC', id: 'ASC' } });
  }
  async appliedAmount(manager: EntityManager, paymentId: string): Promise<number> {
    const row = await manager
      .getRepository(DepositApplication)
      .createQueryBuilder('application')
      .select('COALESCE(SUM(application.amount), 0)', 'amount')
      .where('application.paymentId = :paymentId AND application.voidedAt IS NULL', { paymentId })
      .getRawOne<{ amount: string }>();
    return Number(row?.amount ?? 0);
  }
  insertDepositApplication(
    manager: EntityManager,
    input: Omit<DepositApplication, 'id' | 'createdAt'>,
  ): Promise<DepositApplication> {
    const repository = manager.getRepository(DepositApplication);
    return repository.save(repository.create(input));
  }
  findDepositApplication(id: string): Promise<DepositApplication | null> {
    return this.repository.manager.getRepository(DepositApplication).findOneBy({ id });
  }
  lockDepositApplication(manager: EntityManager, id: string): Promise<DepositApplication | null> {
    return manager
      .getRepository(DepositApplication)
      .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
  }
  saveDepositApplication(
    manager: EntityManager,
    value: DepositApplication,
  ): Promise<DepositApplication> {
    return manager.getRepository(DepositApplication).save(value);
  }
  findById(id: string): Promise<Payment | null> {
    return this.repository.findOneBy({ id });
  }
  findForUpdate(manager: EntityManager, id: string): Promise<Payment | null> {
    return manager
      .getRepository(Payment)
      .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
  }
  list(reservationId: string, manager?: EntityManager): Promise<Payment[]> {
    return (manager?.getRepository(Payment) ?? this.repository).find({
      where: { reservationId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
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
