import { Column, Entity, ForeignKey, Index, PrimaryColumn } from 'typeorm';
@Entity({ name: 'payment_voids' })
@Index('idx_payment_voids_actor', ['recordedBy'])
export class PaymentVoid {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'pk_payment_voids' })
  @ForeignKey('payments', 'id', { name: 'fk_payment_void_refund', onDelete: 'RESTRICT' })
  refundPaymentId!: string;
  @Column({ type: 'uuid' })
  @ForeignKey('users', 'id', { name: 'fk_payment_void_actor', onDelete: 'RESTRICT' })
  recordedBy!: string;
  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;
}
