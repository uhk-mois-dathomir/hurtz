import { Check, Column, Entity, ForeignKey, Index, PrimaryGeneratedColumn } from 'typeorm';
import { numericTransformer } from '../../../common/database/numeric.transformer';
@Entity({ name: 'deposit_applications' })
@Index('idx_deposit_applications_payment', ['paymentId'])
@Index('idx_deposit_applications_reservation', ['reservationId', 'createdAt'])
@Index('idx_deposit_applications_charge', ['chargeId'])
@Index('idx_deposit_applications_recorder', ['recordedBy'])
@Index('idx_deposit_applications_voider', ['voidedBy'])
@Check('chk_deposit_application_amount', 'amount > 0 AND amount <= 99999999.99')
@Check('chk_deposit_application_currency', "currency ~ '^[A-Z]{3}$'")
@Check('chk_deposit_application_void', '("voidedAt" IS NULL) = ("voidedBy" IS NULL)')
export class DepositApplication {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @ForeignKey('payments', 'id', { name: 'fk_deposit_application_payment', onDelete: 'RESTRICT' })
  @Column({ type: 'uuid' })
  paymentId!: string;
  @ForeignKey('reservations', 'id', {
    name: 'fk_deposit_application_reservation',
    onDelete: 'RESTRICT',
  })
  @Column({ type: 'uuid' })
  reservationId!: string;
  @ForeignKey('reservation_charges', 'id', {
    name: 'fk_deposit_application_charge',
    onDelete: 'RESTRICT',
  })
  @Column({ type: 'uuid' })
  chargeId!: string;
  @Column({ type: 'numeric', precision: 10, scale: 2, transformer: numericTransformer })
  amount!: number;
  @Column({ type: 'char', length: 3 }) currency!: string;
  @ForeignKey('users', 'id', { name: 'fk_deposit_application_recorder', onDelete: 'RESTRICT' })
  @Column({ type: 'uuid' })
  recordedBy!: string;
  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' }) createdAt!: Date;
  @Column({ type: 'timestamptz', nullable: true }) voidedAt!: Date | null;
  @ForeignKey('users', 'id', { name: 'fk_deposit_application_voider', onDelete: 'RESTRICT' })
  @Column({ type: 'uuid', nullable: true })
  voidedBy!: string | null;
}
