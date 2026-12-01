import { Check, Column, Entity, ForeignKey, Index, PrimaryGeneratedColumn } from 'typeorm';

import type { PaymentVoid } from './payment-void.entity';
import { numericTransformer } from '../../../common/database/numeric.transformer';

export enum PaymentKind {
  RENTAL = 'RENTAL',
  REFUND = 'REFUND',
}

export enum PaymentStatus {
  PENDING = 'PENDING',
  PAID = 'PAID',
  FAILED = 'FAILED',
}

export enum PaymentMethod {
  CASH = 'CASH',
  BANK_TRANSFER = 'BANK_TRANSFER',
  CARD = 'CARD',
}

@Entity({ name: 'payments' })
@Index('idx_payments_reservation_created', ['reservationId', 'createdAt'])
@Index('idx_payments_original', ['originalPaymentId'])
@Index('idx_payments_reservation_status', ['reservationId', 'status'])
@Check('payments_kind_check', "\"kind\" IN ('RENTAL','REFUND')")
@Check('payments_status_check', "\"status\" IN ('PENDING','PAID','FAILED')")
@Check('payments_method_check', "\"method\" IN ('CASH','BANK_TRANSFER','CARD')")
@Check('chk_payment_amount', '((amount > (0)::numeric) AND (amount <= 99999999.99))')
@Check('payments_currency_check', "(currency ~ '^[A-Z]{3}$'::text)")
@Check('chk_payment_paid_at', '(((status)::text = \'PAID\'::text) = ("paidAt" IS NOT NULL))')
@Check(
  'chk_payment_original',
  '(((kind)::text = \'REFUND\'::text) = ("originalPaymentId" IS NOT NULL))',
)
@Check(
  'chk_payment_not_self_refund',
  '(("originalPaymentId" IS NULL) OR ("originalPaymentId" <> id))',
)
@Index('idx_payments_recorder', { synchronize: false })
export class Payment {
  /** Append-only correction loaded by the payments repository, never a mutable payment column. */
  voidRecord?: PaymentVoid | null;
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ForeignKey('reservations', 'id', {
    name: 'payments_reservationId_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  })
  @Column({ type: 'uuid' })
  reservationId!: string;

  @Column({ type: 'varchar', length: 16 })
  kind!: PaymentKind;

  @Column({ type: 'varchar', length: 16, default: PaymentStatus.PENDING })
  status!: PaymentStatus;

  @Column({ type: 'varchar', length: 20 })
  method!: PaymentMethod;

  @Column({ type: 'numeric', precision: 10, scale: 2, transformer: numericTransformer })
  amount!: number;

  @Column({ type: 'char', length: 3 })
  currency!: string;

  @ForeignKey('payments', 'id', {
    name: 'payments_originalPaymentId_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  })
  @Column({ type: 'uuid', nullable: true })
  originalPaymentId!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

  @ForeignKey('users', 'id', {
    name: 'payments_recordedBy_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  })
  @Column({ type: 'uuid' })
  recordedBy!: string;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  updatedAt!: Date;
}
