import { Module } from '@nestjs/common';

import { VehiclesModule } from '../vehicles/vehicles.module';
import { FleetController } from './controllers/fleet.controller';
import { FleetService } from './services/fleet.service';

@Module({
  imports: [VehiclesModule],
  controllers: [FleetController],
  providers: [FleetService],
  exports: [FleetService],
})
export class FleetModule {}
