import { Module } from '@nestjs/common';

import { AuditModule } from '../modules/audit/audit.module';
import { AuthModule } from '../modules/auth/auth.module';
import { BranchesModule } from '../modules/branches/branches.module';
import { VehiclesModule } from '../modules/vehicles/vehicles.module';
import { ReservationsModule } from '../modules/reservations/reservations.module';
import { McpService } from './services/mcp.service';

@Module({
  imports: [AuthModule, AuditModule, BranchesModule, ReservationsModule, VehiclesModule],
  providers: [McpService],
  exports: [McpService],
})
export class McpModule {}
