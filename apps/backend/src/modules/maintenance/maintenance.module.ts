import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { DataMaintenanceService } from './services/data-maintenance.service';

@Module({
  imports: [AuthModule, ReservationsModule],
  providers: [DataMaintenanceService],
})
export class MaintenanceModule {}
