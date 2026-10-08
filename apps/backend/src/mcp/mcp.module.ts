import { Module } from '@nestjs/common';

import { AuditModule } from '../modules/audit/audit.module';
import { ApprovalsModule } from '../modules/approvals/approvals.module';
import { AuthModule } from '../modules/auth/auth.module';
import { ReservationsModule } from '../modules/reservations/reservations.module';
import { McpService } from './services/mcp.service';

@Module({
  imports: [AuthModule, AuditModule, ApprovalsModule, ReservationsModule],
  providers: [McpService],
  exports: [McpService],
})
export class McpModule {}
