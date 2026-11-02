import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { VehicleImage } from './entities/vehicle-image.entity';
import { VehicleImagesRepository } from './repositories/vehicle-images.repository';
import { VehicleImagesService } from './services/vehicle-images.service';
import {
  PublicVehicleImagesController,
  FleetVehicleImagesController,
} from './controllers/vehicle-images.controller';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { VehiclesController } from './controllers/vehicles.controller';
import { VehicleEvent } from './entities/vehicle-event.entity';
import { Vehicle } from './entities/vehicle.entity';
import { VehicleEventsRepository } from './repositories/vehicle-events.repository';
import { VehiclesRepository } from './repositories/vehicles.repository';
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
