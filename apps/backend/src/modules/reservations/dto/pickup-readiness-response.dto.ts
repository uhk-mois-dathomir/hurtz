import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

import { DriverReadinessResponseDto } from '../../customers/dto/driver-readiness.dto';
import { ReservationPaymentStatus } from '../domain/reservation-balance';

export enum PickupBlockerCode {
  RESERVATION_STATUS = 'RESERVATION_STATUS',
  PICKUP_WINDOW = 'PICKUP_WINDOW',
  BRANCH_OPEN = 'BRANCH_OPEN',
  VEHICLE_AVAILABLE = 'VEHICLE_AVAILABLE',
  DRIVER_PROFILE = 'DRIVER_PROFILE',
}

export class PickupReadinessCheckDto {
  @ApiProperty({ enum: PickupBlockerCode, enumName: 'PickupBlockerCode' })
  code!: PickupBlockerCode;

  isOk!: boolean;

  @ApiPropertyOptional({ nullable: true, type: String })
  reasonCode!: string | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  detail!: string | null;
}

export class PickupPaymentInfoDto {
  isPaid!: boolean;

  remainingAmount!: number;

  currency!: string;

  @ApiProperty({ enum: ReservationPaymentStatus, enumName: 'ReservationPaymentStatus' })
  paymentStatus!: ReservationPaymentStatus;
}

export class PickupReadinessResponseDto {
  @ApiProperty({ description: 'True only when every server-side hard blocker passes.' })
  canPickup!: boolean;

  @ApiProperty({ type: [PickupReadinessCheckDto] })
  checks!: PickupReadinessCheckDto[];

  @ApiProperty({ nullable: true, type: DriverReadinessResponseDto })
  driverReadiness!: DriverReadinessResponseDto | null;

  @ApiProperty({
    type: PickupPaymentInfoDto,
    description: 'Informative payment status; unpaid rent does not block vehicle hand-over.',
  })
  payment!: PickupPaymentInfoDto;
}
