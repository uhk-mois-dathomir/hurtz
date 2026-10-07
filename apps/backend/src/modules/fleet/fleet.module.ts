import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { AuthModule } from '../auth/auth.module';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { FleetController } from './controllers/fleet.controller';
import { FleetService } from './services/fleet.service';

@Module({
  imports: [AuthModule, VehiclesModule],
  controllers: [FleetController],
  providers: [FleetService],
  exports: [FleetService],
})
export class FleetModule {}
