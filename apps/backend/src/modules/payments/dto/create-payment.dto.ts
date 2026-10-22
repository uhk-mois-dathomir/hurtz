import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsIn, IsNumber, IsUUID, Max, Min } from 'class-validator';
import { PaymentKind, PaymentMethod } from '../entities/payment.entity';
export class CreatePaymentDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID() reservationId!: string;
  @ApiProperty({ enum: [PaymentKind.RENTAL] })
  @IsIn([PaymentKind.RENTAL])
  kind!: PaymentKind.RENTAL;
  @ApiProperty({ minimum: 0.01, maximum: 99999999.99 })
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'Částka musí být číslo s nejvýše dvěma desetinnými místy.' })
  @Min(0.01, { message: 'Částka musí být alespoň 0,01.' })
  @Max(99999999.99, { message: 'Částka nesmí překročit 99 999 999,99.' })
  amount!: number;
  @ApiProperty({ enum: PaymentMethod }) @IsEnum(PaymentMethod) method!: PaymentMethod;
}
