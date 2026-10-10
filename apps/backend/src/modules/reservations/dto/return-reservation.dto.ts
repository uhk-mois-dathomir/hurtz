import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Min, Max, IsOptional, IsString, MaxLength } from 'class-validator';

export class ReturnReservationDto {
  @ApiPropertyOptional({
    minimum: 0,
    maximum: 100,
    description: 'Fuel or battery level in percent.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  fuelPercent?: number;
  @ApiPropertyOptional({ maxLength: 2000 })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  conditionNotes?: string;

  @ApiProperty({ minimum: 0, example: 43120 })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  odometerKm!: number;
}
