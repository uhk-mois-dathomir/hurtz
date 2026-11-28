import { FleetCalendarService } from './services/fleet-calendar.service';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { BranchesModule } from '../branches/branches.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { FleetController } from './controllers/fleet.controller';
import { VehicleServiceRecordsController } from './controllers/vehicle-service-records.controller';
import { VehicleServiceRecord } from './entities/vehicle-service-record.entity';
import { VehicleServiceRecordsRepository } from './repositories/vehicle-service-records.repository';
import { FleetService } from './services/fleet.service';
import { VehicleServiceRecordsService } from './services/vehicle-service-records.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([VehicleServiceRecord]),
    AuditModule,
    AuthModule,
    BranchesModule,
    VehiclesModule,
    ReservationsModule,
  ],
  controllers: [FleetController, VehicleServiceRecordsController],
  providers: [
    FleetService,
    FleetCalendarService,
    VehicleServiceRecordsRepository,
    VehicleServiceRecordsService,
  ],
  exports: [FleetService],
})
export class FleetModule {}
