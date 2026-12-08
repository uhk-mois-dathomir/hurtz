import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MaxLength } from 'class-validator';

import { PaymentAmountDto } from './create-payment.dto';
import { PaymentResponseDto } from './payment-response.dto';

/** How a card payment is taken: the real gateway in test mode, or the built-in simulation. */
export enum CardGateway {
  STRIPE = 'STRIPE',
  SIMULATION = 'SIMULATION',
}

export class CardGatewayResponseDto {
  @ApiProperty({ enum: CardGateway, enumName: 'CardGateway' })
  gateway!: CardGateway;
}

export class CreateCheckoutSessionDto extends PaymentAmountDto {
  /**
   * Application page the gateway returns the customer to. Only a local path is
   * accepted; the origin always comes from the server's trusted origin list.
   */
  @ApiProperty({ example: '/reservations/3f0c5a52-7a43-4a0f-9a55-0d6f1c6f4d11' })
  @IsString()
  @MaxLength(200)
  @Matches(/^\/(?!\/)[A-Za-z0-9\-._~/]*$/, { message: 'returnPath must be a local path.' })
  returnPath!: string;
}

export class CheckoutSessionResponseDto {
  /** Hosted payment page the browser is redirected to. */
  @ApiProperty({ format: 'uri' })
  url!: string;
}

export enum CheckoutSessionStatus {
  /** The gateway collected the money and the payment is in the ledger. */
  PAID = 'PAID',
  /** The customer has not finished paying yet. */
  OPEN = 'OPEN',
  /** The checkout lapsed without a payment. */
  EXPIRED = 'EXPIRED',
  /** The money arrived but could no longer be booked, so it was sent back to the card. */
  REFUNDED = 'REFUNDED',
}

export class CheckoutSessionStatusDto {
  @ApiProperty({ enum: CheckoutSessionStatus, enumName: 'CheckoutSessionStatus' })
  status!: CheckoutSessionStatus;

  @ApiProperty({ type: PaymentResponseDto, nullable: true })
  payment!: PaymentResponseDto | null;
}

export class CheckoutSessionParamsDto {
  @ApiProperty({ example: 'cs_test_a1B2c3' })
  @IsString()
  @Matches(/^cs_test_[A-Za-z0-9]{1,200}$/, { message: 'sessionId is not a checkout session.' })
  sessionId!: string;
}
