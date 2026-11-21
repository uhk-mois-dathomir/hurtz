import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class VehicleHandoverDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  odometerKm!: number;

  @ApiPropertyOptional({ description: 'Fuel or battery level in percent.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  fuelPercent?: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  conditionNotes?: string;
}
