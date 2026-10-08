import { Module } from '@nestjs/common';

import { AssistantModule } from '../assistant/assistant.module';
import { ApprovalsModule } from '../modules/approvals/approvals.module';
import { AuthModule } from '../modules/auth/auth.module';
import { DataMaintenanceService } from './services/data-maintenance.service';

@Module({
  imports: [AuthModule, ApprovalsModule, AssistantModule],
  providers: [DataMaintenanceService],
})
export class MaintenanceModule {}
