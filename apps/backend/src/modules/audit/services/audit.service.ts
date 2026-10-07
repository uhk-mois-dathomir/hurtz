import { Injectable } from '@nestjs/common';

import {
  AuditRepository,
  type CreateAuditLogInput,
} from '../repositories/audit.repository';

@Injectable()
export class AuditService {
  constructor(private readonly auditRepository: AuditRepository) {}

  record(input: CreateAuditLogInput): Promise<void> {
    return this.auditRepository.create(input);
  }
}
