import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { VehiclesController } from './controllers/vehicles.controller';
import { VehicleEvent } from './entities/vehicle-event.entity';
import { Vehicle } from './entities/vehicle.entity';
import { VehicleEventsRepository } from './repositories/vehicle-events.repository';
import { VehiclesRepository } from './repositories/vehicles.repository';
import { VehiclesService } from './services/vehicles.service';

@Module({
  imports: [TypeOrmModule.forFeature([Vehicle, VehicleEvent])],
  controllers: [VehiclesController],
  providers: [VehiclesRepository, VehicleEventsRepository, VehiclesService],
  exports: [VehiclesService],
})
export class VehiclesModule {}
