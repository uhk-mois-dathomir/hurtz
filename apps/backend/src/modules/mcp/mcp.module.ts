import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { BranchesModule } from '../branches/branches.module';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { CustomersModule } from '../customers/customers.module';
import { PaymentsModule } from '../payments/payments.module';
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
  ],
  providers: [McpService],
  exports: [McpService],
})
export class McpModule {}
