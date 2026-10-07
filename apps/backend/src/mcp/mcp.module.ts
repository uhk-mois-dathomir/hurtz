import { Module } from '@nestjs/common';

import { AuditModule } from '../modules/audit/audit.module';
import { AuthModule } from '../modules/auth/auth.module';
import { ReservationsModule } from '../modules/reservations/reservations.module';
import { McpService } from './services/mcp.service';

@Module({
  imports: [AuthModule, AuditModule, ReservationsModule],
  providers: [McpService],
  exports: [McpService],
})
export class McpModule {}
