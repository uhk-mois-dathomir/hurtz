import { Module, type OnApplicationBootstrap } from '@nestjs/common';
import { ScheduleModule, SchedulerRegistry } from '@nestjs/schedule';

import { AuthModule } from '../auth/auth.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { OAuthModule } from '../oauth/oauth.module';
import { DATA_CLEANUP_INTERVAL, DataMaintenanceService } from './services/data-maintenance.service';

@Module({
  imports: [ScheduleModule.forRoot(), AuthModule, ReservationsModule, OAuthModule],
  providers: [DataMaintenanceService],
})
export class MaintenanceModule implements OnApplicationBootstrap {
  constructor(private readonly schedules: SchedulerRegistry) {}

  onApplicationBootstrap(): void {
    this.schedules.getInterval<NodeJS.Timeout>(DATA_CLEANUP_INTERVAL).unref();
  }
}
