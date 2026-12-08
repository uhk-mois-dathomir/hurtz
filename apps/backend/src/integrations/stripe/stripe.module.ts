import { Module } from '@nestjs/common';

import { StripeClient } from './clients/stripe.client';
import { StripeCheckoutService } from './services/stripe-checkout.service';

@Module({
  providers: [StripeClient, StripeCheckoutService],
  exports: [StripeCheckoutService],
})
export class StripeModule {}
