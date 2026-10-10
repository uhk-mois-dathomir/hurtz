import { Column, Entity, Index, PrimaryGeneratedColumn, Check, ForeignKey } from 'typeorm';

export enum AuditSource {
  MCP = 'MCP',
  REST = 'REST',
}

@Entity({ name: 'audit_logs' })
@Index('idx_audit_logs_actor_created_at', ['actorUserId', 'createdAt'])
@Index('idx_audit_logs_entity', ['entityType', 'entityId'])
@Check(
  'audit_logs_source_check',
  "((source)::text = ANY ((ARRAY['MCP'::character varying, 'REST'::character varying])::text[]))",
)
export class AuditLog {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @ForeignKey('users', 'id', {
    name: 'audit_logs_actorUserId_fkey',
    onDelete: 'RESTRICT',
    onUpdate: 'NO ACTION',
  })
  @Column({ type: 'uuid' })
  actorUserId!: string;

  @Column({ type: 'varchar', length: 32 })
  source!: AuditSource;

  @Column({ type: 'varchar', length: 80 })
  action!: string;

  @Column({ type: 'varchar', length: 80 })
  entityType!: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  entityId!: string | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata!: Record<string, unknown> | null;

  @Column({ type: 'timestamptz', default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;
}
