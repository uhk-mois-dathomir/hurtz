import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { BranchesModule } from '../branches/branches.module';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { McpService } from './services/mcp.service';

@Module({
  imports: [AuthModule, AuditModule, BranchesModule, ReservationsModule, VehiclesModule],
  providers: [McpService],
  exports: [McpService],
})
export class McpModule {}
