import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { BranchesModule } from '../branches/branches.module';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { CustomersModule } from '../customers/customers.module';
import { PaymentsModule } from '../payments/payments.module';
import { AdminModule } from '../admin/admin.module';
import { FleetModule } from '../fleet/fleet.module';
import { AdminMcpTools } from './services/admin-mcp-tools';
import { CustomerMcpTools } from './services/customer-mcp-tools';
import { McpService } from './services/mcp.service';

@Module({
  imports: [
    AuthModule,
    AuditModule,
    BranchesModule,
    ReservationsModule,
    VehiclesModule,
    CustomersModule,
    PaymentsModule,
    AdminModule,
    FleetModule,
  ],
  providers: [McpService, AdminMcpTools, CustomerMcpTools],
  exports: [McpService],
})
export class McpModule {}
