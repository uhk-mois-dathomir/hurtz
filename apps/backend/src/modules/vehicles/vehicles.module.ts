import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import {
  FleetVehicleImagesController,
  PublicVehicleImagesController,
} from './controllers/vehicle-images.controller';
import { VehiclesController } from './controllers/vehicles.controller';
import { VehicleEvent } from './entities/vehicle-event.entity';
import { VehicleImage } from './entities/vehicle-image.entity';
import { Vehicle } from './entities/vehicle.entity';
import { VehicleEventsRepository } from './repositories/vehicle-events.repository';
import { VehicleImagesRepository } from './repositories/vehicle-images.repository';
import { VehiclesRepository } from './repositories/vehicles.repository';
import { VehicleImagesService } from './services/vehicle-images.service';
import { VehiclesService } from './services/vehicles.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Vehicle, VehicleEvent, VehicleImage]),
    AuditModule,
    AuthModule,
  ],
  controllers: [VehiclesController, PublicVehicleImagesController, FleetVehicleImagesController],
  providers: [
    VehiclesRepository,
    VehicleEventsRepository,
    VehiclesService,
    VehicleImagesRepository,
    VehicleImagesService,
  ],
  exports: [VehiclesService, VehicleImagesService],
})
export class VehiclesModule {}
