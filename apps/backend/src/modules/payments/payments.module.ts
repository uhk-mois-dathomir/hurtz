import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { StripeModule } from '../../integrations/stripe/stripe.module';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { PaymentWebhooksController } from './controllers/payment-webhooks.controller';
import { PaymentsController } from './controllers/payments.controller';
import { PaymentVoid } from './entities/payment-void.entity';
import { Payment } from './entities/payment.entity';
import { PaymentsRepository } from './repositories/payments.repository';
import { CardCheckoutService } from './services/card-checkout.service';
import { PaymentsService } from './services/payments.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Payment, PaymentVoid]),
    AuthModule,
    AuditModule,
    ReservationsModule,
    StripeModule,
  ],
  controllers: [PaymentsController, PaymentWebhooksController],
  providers: [PaymentsRepository, PaymentsService, CardCheckoutService],
  exports: [PaymentsService],
})
export class PaymentsModule {}
