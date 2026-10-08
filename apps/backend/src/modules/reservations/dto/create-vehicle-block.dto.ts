import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsString, MaxLength, MinLength } from 'class-validator';

export class CreateVehicleBlockDto {
  @ApiProperty()
  @Type(() => Date)
  @IsDate()
  startAt!: Date;
  @ApiProperty()
  @Type(() => Date)
  @IsDate()
  endAt!: Date;
  @ApiProperty({ maxLength: 240 })
  @IsString()
  @MinLength(1)
  @MaxLength(240)
  reason!: string;
}
