import { ReservationAmendment } from './entities/reservation-amendment.entity';
import { CustomersModule } from '../customers/customers.module';
import { ReservationCharge } from './entities/reservation-charge.entity';
import { ReservationChargesRepository } from './repositories/reservation-charges.repository';
import { ReservationBillingService } from './services/reservation-billing.service';
import { ReservationChargesController } from './controllers/reservation-charges.controller';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthModule } from '../auth/auth.module';
import { AuditModule } from '../audit/audit.module';
import { BranchesModule } from '../branches/branches.module';
import { VehiclesModule } from '../vehicles/vehicles.module';
import { ReservationsController } from './controllers/reservations.controller';
import { Reservation } from './entities/reservation.entity';
import { ReservationIdempotency } from './entities/reservation-idempotency.entity';
import { VehicleBlock } from './entities/vehicle-block.entity';
import { ReservationsRepository } from './repositories/reservations.repository';
import { VehicleBlocksRepository } from './repositories/vehicle-blocks.repository';
import { ReservationsService } from './services/reservations.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Reservation,
      ReservationIdempotency,
      VehicleBlock,
      ReservationAmendment,
      ReservationCharge,
    ]),
    AuthModule,
    CustomersModule,
    AuditModule,
    BranchesModule,
    VehiclesModule,
  ],
  controllers: [ReservationsController, ReservationChargesController],
  providers: [
    ReservationsRepository,
    VehicleBlocksRepository,
    ReservationsService,
    ReservationChargesRepository,
    ReservationBillingService,
  ],
  exports: [ReservationsService, ReservationBillingService],
})
export class ReservationsModule {}
