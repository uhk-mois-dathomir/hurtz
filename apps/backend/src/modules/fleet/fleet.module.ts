import { TypeOrmModule } from '@nestjs/typeorm';
import { AuditModule } from '../audit/audit.module';
import { VehicleServiceRecord } from './entities/vehicle-service-record.entity';
import { VehicleServiceRecordsRepository } from './repositories/vehicle-service-records.repository';
import { VehicleServiceRecordsService } from './services/vehicle-service-records.service';
import { VehicleServiceRecordsController } from './controllers/vehicle-service-records.controller';
import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { BranchesModule } from '../branches/branches.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { FleetController } from './controllers/fleet.controller';
import { FleetService } from './services/fleet.service';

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
  providers: [FleetService, VehicleServiceRecordsRepository, VehicleServiceRecordsService],
  exports: [FleetService],
})
export class FleetModule {}
