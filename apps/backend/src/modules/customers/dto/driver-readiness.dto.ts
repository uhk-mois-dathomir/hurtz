import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDate, IsOptional } from 'class-validator';

import {
  DriverReadinessCheck,
  DriverReadinessResult,
  type DriverReadiness,
  type DriverReadinessItem,
} from '../domain/driver-readiness';

export class DriverReadinessQueryDto {
  @ApiPropertyOptional({ description: 'Planned pick-up; defaults to now.' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  startAt?: Date;

  @ApiPropertyOptional({ description: 'Planned return; the licence must still be valid then.' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  endAt?: Date;
}

export class DriverReadinessItemDto implements DriverReadinessItem {
  @ApiProperty({ enum: DriverReadinessCheck, enumName: 'DriverReadinessCheck' })
  check!: DriverReadinessCheck;

  @ApiProperty({ enum: DriverReadinessResult, enumName: 'DriverReadinessResult' })
  result!: DriverReadinessResult;
}

export class DriverReadinessResponseDto implements DriverReadiness {
  isReady!: boolean;

  @ApiProperty({ type: [DriverReadinessItemDto] })
  checks!: DriverReadinessItemDto[];

  static fromReadiness(readiness: DriverReadiness): DriverReadinessResponseDto {
    return { isReady: readiness.isReady, checks: [...readiness.checks] };
  }
}
