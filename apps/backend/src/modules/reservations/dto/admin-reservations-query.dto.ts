import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsIn, IsISO8601, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { ReservationStatus } from '../entities/reservation.entity';
import { AdminReservationView } from '../domain/admin-reservation-view';

export class AdminReservationsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(ReservationStatus)
  status?: ReservationStatus;

  @ApiPropertyOptional({
    description: 'Matches customer name/e-mail or vehicle make/model.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  query?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsISO8601({ strict: true })
  startFrom?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsISO8601({ strict: true })
  startTo?: string;

  @ApiPropertyOptional({
    description: 'Ordering by pick-up time; ASC lists the nearest pick-ups first',
  })
  @IsOptional()
  @IsIn(['ASC', 'DESC'])
  order: 'ASC' | 'DESC' = 'DESC';

  @ApiPropertyOptional({
    enum: AdminReservationView,
    enumName: 'AdminReservationView',
    description: 'Operational queue; "today" uses the business time zone.',
  })
  @IsOptional()
  @IsEnum(AdminReservationView)
  view?: AdminReservationView;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Only reservations of this customer account.',
  })
  @IsOptional()
  @IsUUID()
  customerUserId?: string;
}
