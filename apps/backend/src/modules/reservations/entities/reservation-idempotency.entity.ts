import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** A completed booking request is replayed, never executed a second time. */
@Entity({ name: 'reservation_idempotency' })
@Index('idx_reservation_idempotency_owner_key', ['userId', 'key'], { unique: true })
@Index('idx_reservation_idempotency_created_at', ['createdAt'])
export class ReservationIdempotency {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @Column({ type: 'varchar', length: 128 })
  key!: string;

  @Column({ type: 'char', length: 64 })
  requestHash!: string;

  @Column({ type: 'uuid', nullable: true })
  reservationId!: string | null;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;
}
