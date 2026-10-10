import { Column, Entity, Index, PrimaryGeneratedColumn, ForeignKey } from 'typeorm';

/** A completed booking request is replayed, never executed a second time. */
@Entity({ name: 'reservation_idempotency' })
@Index('idx_reservation_idempotency_owner_key', ['userId', 'key'], { unique: true })
@Index('idx_reservation_idempotency_created_at', ['createdAt'])
export class ReservationIdempotency {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ForeignKey('users', 'id', {
    name: 'reservation_idempotency_userId_fkey',
    onDelete: 'CASCADE',
    onUpdate: 'NO ACTION',
  })
  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'varchar', length: 128 })
  key!: string;

  @Column({ type: 'char', length: 64 })
  requestHash!: string;

  @ForeignKey('reservations', 'id', {
    name: 'reservation_idempotency_reservationId_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  })
  @Column({ type: 'uuid', nullable: true })
  reservationId!: string | null;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;
}
