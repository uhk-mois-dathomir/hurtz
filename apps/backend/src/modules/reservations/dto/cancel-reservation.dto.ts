import { IsString, Matches, MaxLength, ValidateIf } from 'class-validator';

import { MAX_CANCELLATION_REASON_LENGTH } from '../domain/reservation-helpers';

export class CancelReservationDto {
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsString()
  @MaxLength(MAX_CANCELLATION_REASON_LENGTH)
  @Matches(/\S/)
  reason?: string;
}
