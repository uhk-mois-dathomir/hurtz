import { CustomersModule } from '../customers/customers.module';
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
    ]),
    AuthModule,
    CustomersModule,
    AuditModule,
    BranchesModule,
    VehiclesModule,
  ],
  controllers: [ReservationsController],
  providers: [
    ReservationsRepository,
    VehicleBlocksRepository,
    ReservationsService,
  ],
  exports: [ReservationsService],
})
export class ReservationsModule {}
