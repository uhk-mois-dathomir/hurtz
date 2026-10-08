import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';

import {
  AuditRepository,
  type CreateAuditLogInput,
} from '../repositories/audit.repository';

@Injectable()
export class AuditService {
  constructor(private readonly auditRepository: AuditRepository) {}

  record(input: CreateAuditLogInput, manager?: EntityManager): Promise<void> {
    return this.auditRepository.create(input, manager);
  }
}
