import { Module } from '@nestjs/common';

import { AssistantModule } from '../../assistant/assistant.module';
import { ApprovalsModule } from '../approvals/approvals.module';
import { AuthModule } from '../auth/auth.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { DataMaintenanceService } from './services/data-maintenance.service';

@Module({
  imports: [AuthModule, ApprovalsModule, AssistantModule, ReservationsModule],
  providers: [DataMaintenanceService],
})
export class MaintenanceModule {}
