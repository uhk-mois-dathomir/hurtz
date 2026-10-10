import { ApiProperty } from '@nestjs/swagger';
import { ReservationCharge, ReservationChargeKind } from '../entities/reservation-charge.entity';
export class ReservationChargeResponseDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) reservationId!: string;
  @ApiProperty({ enum: ReservationChargeKind }) kind!: ReservationChargeKind;
  @ApiProperty({ type: String, nullable: true }) source!: string | null;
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
      source: charge.source ?? null,
      description: charge.description,
      amount: charge.amount,
      currency: charge.currency,
      createdAt: charge.createdAt,
      voidedAt: charge.voidedAt,
    };
  }
}
