import { ApiProperty } from '@nestjs/swagger';
import { ReservationCharge, ReservationChargeKind } from '../entities/reservation-charge.entity';
export class ReservationChargeResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) reservationId!: string;
  @ApiProperty({ enum: ReservationChargeKind }) kind!: ReservationChargeKind;
  @ApiProperty() description!: string;
  @ApiProperty() amount!: number;
  @ApiProperty() currency!: string;
  @ApiProperty({ type: String, format: 'date-time' }) createdAt!: Date;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) voidedAt!: Date | null;
  static fromEntity(this: void, charge: ReservationCharge): ReservationChargeResponseDto {
    return {
      id: charge.id,
      reservationId: charge.reservationId,
      kind: charge.kind,
      description: charge.description,
      amount: charge.amount,
      currency: charge.currency,
      createdAt: charge.createdAt,
      voidedAt: charge.voidedAt,
    };
  }
}
