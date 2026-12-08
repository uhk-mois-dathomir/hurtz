import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  Post,
  Req,
  type RawBodyRequest,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request } from 'express';

import { CardCheckoutService } from '../services/card-checkout.service';

/**
 * Server-to-server notifications from Stripe. There is no session here: the
 * request is authenticated by its signature over the untouched request body.
 */
@ApiExcludeController()
@Controller('payments/stripe')
export class PaymentWebhooksController {
  constructor(private readonly checkout: CardCheckoutService) {}

  @Post('webhook')
  @HttpCode(200)
  async handleStripeEvent(
    @Req() request: RawBodyRequest<Request>,
    @Headers('stripe-signature') signature: string | undefined,
  ): Promise<{ readonly received: true }> {
    if (request.rawBody === undefined) {
      throw new BadRequestException({
        message: 'Webhook body is missing.',
        code: 'PAYMENT_WEBHOOK_BODY_MISSING',
      });
    }
    await this.checkout.handleWebhook(request.rawBody, signature);
    return { received: true };
  }
}
