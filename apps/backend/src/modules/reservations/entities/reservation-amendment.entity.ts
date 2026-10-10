import { Check, Column, Entity, ForeignKey, Index, PrimaryGeneratedColumn } from 'typeorm';
import { numericTransformer } from '../../../common/database/numeric.transformer';
import { AuditSource } from '../../audit/entities/audit-log.entity';

@Entity('reservation_amendments')
@Index('idx_amendments_reservation', ['reservationId'])
@Index('idx_amendments_customer', ['customerUserId'])
@Check('chk_amendment_dates', '"previousEndAt" > "previousStartAt" AND "endAt" > "startAt"')
@Check(
  'chk_amendment_prices',
  '"previousTotalPrice" >= 0 AND "totalPrice" >= 0 AND "previousRentalDays" > 0 AND "rentalDays" > 0',
)
@Check('chk_amendment_fingerprint', "fingerprint ~ '^[a-f0-9]{64}$'")
@Check('chk_amendment_source', "source IN ('REST','MCP')")
export class ReservationAmendment {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @ForeignKey('reservations', 'id', { name: 'fk_amendment_reservation', onDelete: 'RESTRICT' })
  @Column({ type: 'uuid' })
  reservationId!: string;
  @ForeignKey('users', 'id', { name: 'fk_amendment_customer', onDelete: 'RESTRICT' })
  @Column({ type: 'uuid' })
  customerUserId!: string;
  @Column({ type: 'timestamptz' }) previousStartAt!: Date;
  @Column({ type: 'timestamptz' }) previousEndAt!: Date;
  @Column({ type: 'timestamptz' }) startAt!: Date;
  @Column({ type: 'timestamptz' }) endAt!: Date;
  @Column({ type: 'integer' }) previousRentalDays!: number;
  @Column({ type: 'integer' }) rentalDays!: number;
  @Column({ type: 'numeric', precision: 10, scale: 2, transformer: numericTransformer })
  previousTotalPrice!: number;
  @Column({ type: 'numeric', precision: 10, scale: 2, transformer: numericTransformer })
  totalPrice!: number;
  @Column({ type: 'varchar', length: 64 }) fingerprint!: string;
  @Column({ type: 'varchar', length: 10 }) source!: AuditSource;
  @Column({ type: 'text', default: () => '(txid_current())' }) transactionId!: string;
  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' }) createdAt!: Date;
}
