import { ApiProperty } from '@nestjs/swagger';

import { AuditLog, AuditSource } from '../entities/audit-log.entity';

export class AuditLogResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  actorUserId!: string;

  @ApiProperty({ type: String, nullable: true })
  actorName!: string | null;
  @ApiProperty({ type: String, nullable: true })
  actorEmail!: string | null;

  source!: AuditSource;

  action!: string;

  entityType!: string;

  entityId!: string | null;

  @ApiProperty({ type: 'object', additionalProperties: true, nullable: true })
  metadata!: Record<string, unknown> | null;

  createdAt!: Date;

  static fromEntity(this: void, entity: AuditLog): AuditLogResponseDto {
    return {
      id: entity.id,
      actorUserId: entity.actorUserId,
      actorName: null,
      actorEmail: null,
      source: entity.source,
      action: entity.action,
      entityType: entity.entityType,
      entityId: entity.entityId,
      metadata: entity.metadata,
      createdAt: entity.createdAt,
    };
  }
}
