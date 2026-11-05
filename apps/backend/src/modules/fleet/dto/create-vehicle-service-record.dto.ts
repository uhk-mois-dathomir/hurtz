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
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsUUID()
  vehicleBlockId?: string;
  @Type(() => Date)
  @IsDate()
  completedAt!: Date;
  @IsString() @MaxLength(2000) @Matches(/\S/) result!: string;
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @MaxLength(120)
  @Matches(/\S/)
  provider?: string;
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(99999999.99)
  cost!: number;
  @IsInt() @Min(0) @Max(2147483647) odometerKm!: number;
}
