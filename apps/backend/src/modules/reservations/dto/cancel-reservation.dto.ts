import { ApiPropertyOptional } from '@nestjs/swagger';
import { ValidateIf, IsString, MaxLength, Matches } from 'class-validator';
export class CancelReservationDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsString()
  @MaxLength(500)
  @Matches(/\S/)
  reason?: string;
}
