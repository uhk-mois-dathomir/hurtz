import { AfterHoursReturnsService } from './services/after-hours-returns.service';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { BranchesModule } from '../branches/branches.module';
import { CustomersModule } from '../customers/customers.module';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { ReservationsController } from './controllers/reservations.controller';
import { ReservationIdempotency } from './entities/reservation-idempotency.entity';
import { Reservation } from './entities/reservation.entity';
import { VehicleBlock } from './entities/vehicle-block.entity';
import { ReservationsRepository } from './repositories/reservations.repository';
import { VehicleBlocksRepository } from './repositories/vehicle-blocks.repository';
import { RentalLifecycleService } from './services/rental-lifecycle.service';
import { ReservationChangeService } from './services/reservation-change.service';
import { ReservationQuoteService } from './services/reservation-quote.service';
import { ReservationsService } from './services/reservations.service';
import { VehicleBlocksService } from './services/vehicle-blocks.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Reservation, ReservationIdempotency, VehicleBlock]),
    AuthModule,
    CustomersModule,
    AuditModule,
    BranchesModule,
    VehiclesModule,
  ],
  controllers: [ReservationsController],
  providers: [
    AfterHoursReturnsService,
    ReservationsRepository,
    VehicleBlocksRepository,
    ReservationQuoteService,
    ReservationChangeService,
    RentalLifecycleService,
    VehicleBlocksService,
    ReservationsService,
  ],
  exports: [
    AfterHoursReturnsService,
    ReservationsService,
    ReservationQuoteService,
    ReservationChangeService,
    RentalLifecycleService,
    VehicleBlocksService,
  ],
})
export class ReservationsModule {}
