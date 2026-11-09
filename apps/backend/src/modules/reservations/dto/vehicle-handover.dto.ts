import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min, Max, IsOptional, IsString, MaxLength } from 'class-validator';

export class VehicleHandoverDto {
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

  @Type(() => Number)
  @IsInt()
  @Min(0)
  odometerKm!: number;
}
