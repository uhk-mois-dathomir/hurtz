import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsIn, IsNumber, IsUUID, Max, Min } from 'class-validator';
import { PaymentKind, PaymentMethod } from '../entities/payment.entity';
export class CreatePaymentDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID() reservationId!: string;
  @ApiProperty({ enum: [PaymentKind.RENTAL, PaymentKind.DEPOSIT] })
  @IsIn([PaymentKind.RENTAL, PaymentKind.DEPOSIT])
  kind!: PaymentKind.RENTAL | PaymentKind.DEPOSIT;
  @ApiProperty({ minimum: 0.01, maximum: 99999999.99 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(99999999.99)
  amount!: number;
  @ApiProperty({ enum: PaymentMethod }) @IsEnum(PaymentMethod) method!: PaymentMethod;
}
