import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { numericTransformer } from '../../../common/database/numeric.transformer';
export enum PaymentKind {
  RENTAL = 'RENTAL',
  DEPOSIT = 'DEPOSIT',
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
  SIMULATED = 'SIMULATED',
}
@Entity({ name: 'payments' })
@Index('idx_payments_reservation_created', ['reservationId', 'createdAt'])
@Index('idx_payments_original', ['originalPaymentId'])
export class Payment {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ type: 'uuid' }) reservationId!: string;
  @Column({ type: 'varchar', length: 16 }) kind!: PaymentKind;
  @Column({ type: 'varchar', length: 16, default: PaymentStatus.PENDING }) status!: PaymentStatus;
  @Column({ type: 'varchar', length: 20 }) method!: PaymentMethod;
  @Column({ type: 'numeric', precision: 10, scale: 2, transformer: numericTransformer })
  amount!: number;
  @Column({ type: 'char', length: 3 }) currency!: string;
  @Column({ type: 'uuid', nullable: true }) originalPaymentId!: string | null;
  @Column({ type: 'timestamptz', nullable: true }) paidAt!: Date | null;
  @Column({ type: 'uuid' }) recordedBy!: string;
  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' }) createdAt!: Date;
  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' }) updatedAt!: Date;
}
