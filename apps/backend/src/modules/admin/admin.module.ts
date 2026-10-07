import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { AuthModule } from '../auth/auth.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { AdminController } from './controllers/admin.controller';
import { AdminService } from './services/admin.service';

@Module({
  imports: [AuthModule, VehiclesModule, ReservationsModule],
  controllers: [AdminController],
  providers: [AdminService],
})
export class AdminModule {}
