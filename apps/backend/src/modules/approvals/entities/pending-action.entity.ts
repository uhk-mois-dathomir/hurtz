import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export enum PendingActionStatus {
  PENDING = 'PENDING',
  COMPLETED = 'COMPLETED',
  REJECTED = 'REJECTED',
  PROCESSING = 'PROCESSING',
  FAILED = 'FAILED',
}

export enum PendingActionType {
  CREATE_RESERVATION = 'create_reservation',
  CANCEL_RESERVATION = 'cancel_reservation',
}

@Entity({ name: 'assistant_pending_actions' })
@Index('idx_assistant_pending_owner', ['userId', 'status', 'expiresAt'])
export class AssistantPendingAction {
  @PrimaryGeneratedColumn('uuid')
  id!: string;
  @Column({ type: 'uuid' })
  userId!: string;
  @Column({ type: 'uuid', nullable: true })
  conversationId!: string | null;
  @Column({ type: 'varchar', length: 32 })
  actionType!: PendingActionType;
  @Column({ type: 'jsonb' })
  arguments!: Record<string, unknown>;
  @Column({ type: 'varchar', length: 16, default: PendingActionStatus.PENDING })
  status!: PendingActionStatus;
  @Column({ type: 'timestamptz' })
  expiresAt!: Date;
  @Column({ type: 'text', nullable: true })
  resultText!: string | null;
  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;
}
