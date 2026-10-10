import { Check, Column, Entity, ForeignKey, Index, PrimaryGeneratedColumn } from 'typeorm';
import { numericTransformer } from '../../../common/database/numeric.transformer';
export enum ReservationChargeKind {
  MILEAGE = 'MILEAGE',
  LATE_RETURN = 'LATE_RETURN',
  FUEL = 'FUEL',
  DAMAGE = 'DAMAGE',
  ACCESSORY = 'ACCESSORY',
  OTHER = 'OTHER',
}
@Entity({ name: 'reservation_charges' })
@Index('idx_reservation_charges_booking_created', ['reservationId', 'createdAt'])
@Index('idx_reservation_charges_recorder', ['recordedBy'])
@Index('idx_reservation_charges_voider', ['voidedBy'])
@Check('chk_charge_amount', 'amount > 0 AND amount <= 99999999.99')
@Check('chk_charge_kind', "kind IN ('MILEAGE','LATE_RETURN','FUEL','DAMAGE','ACCESSORY','OTHER')")
@Check('chk_charge_currency', "currency ~ '^[A-Z]{3}$'")
@Check('chk_charge_description', 'length(btrim(description)) > 0')
@Check('chk_charge_void', '("voidedAt" IS NULL) = ("voidedBy" IS NULL)')
@Index('idx_charge_automatic_source', ['reservationId', 'source'], {
  unique: true,
  where: 'source IS NOT NULL',
})
@Check('chk_charge_source', "source IN ('RETURN_MILEAGE','RETURN_LATE')")
export class ReservationCharge {
  @Column({ type: 'varchar', length: 20, nullable: true }) source!:
    'RETURN_MILEAGE' | 'RETURN_LATE' | null;
  @PrimaryGeneratedColumn('uuid') id!: string;
  @ForeignKey('reservations', 'id', { name: 'fk_charge_reservation', onDelete: 'RESTRICT' })
  @Column({ type: 'uuid' })
  reservationId!: string;
  @Column({ type: 'varchar', length: 20 }) kind!: ReservationChargeKind;
  @Column({ type: 'varchar', length: 500 }) description!: string;
  @Column({ type: 'numeric', precision: 10, scale: 2, transformer: numericTransformer })
  amount!: number;
  @Column({ type: 'char', length: 3 }) currency!: string;
  @ForeignKey('users', 'id', { name: 'fk_charge_recorder', onDelete: 'RESTRICT' })
  @Column({ type: 'uuid' })
  recordedBy!: string;
  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' }) createdAt!: Date;
  @Column({ type: 'timestamptz', nullable: true }) voidedAt!: Date | null;
  @ForeignKey('users', 'id', { name: 'fk_charge_voider', onDelete: 'RESTRICT' })
  @Column({ type: 'uuid', nullable: true })
  voidedBy!: string | null;
}
