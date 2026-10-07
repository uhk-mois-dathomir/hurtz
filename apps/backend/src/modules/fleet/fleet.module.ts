import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { BranchesModule } from '../branches/branches.module';
import { AuthModule } from '../auth/auth.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { FleetController } from './controllers/fleet.controller';
import { FleetService } from './services/fleet.service';

@Module({
  imports: [AuthModule, BranchesModule, VehiclesModule, ReservationsModule],
  controllers: [FleetController],
  providers: [FleetService],
  exports: [FleetService],
})
export class FleetModule {}
