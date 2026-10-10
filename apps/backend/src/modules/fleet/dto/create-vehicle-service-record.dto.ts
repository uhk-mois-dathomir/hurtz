import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDate,
  IsInt,
  IsNumber,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
export class CreateVehicleServiceRecordDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsUUID()
  vehicleBlockId?: string;
  @ApiProperty({ type: String, format: 'date-time' })
  @Type(() => Date)
  @IsDate()
  completedAt!: Date;
  @ApiProperty({ maxLength: 2000 }) @IsString() @MaxLength(2000) @Matches(/\S/) result!: string;
  @ApiPropertyOptional({ maxLength: 120 })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @MaxLength(120)
  @Matches(/\S/)
  provider?: string;
  @ApiProperty({ minimum: 0, maximum: 99999999.99 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99999999.99)
  cost!: number;
  @ApiProperty({ minimum: 0 }) @IsInt() @Min(0) @Max(2147483647) odometerKm!: number;
}
